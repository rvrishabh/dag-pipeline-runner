# Pipeline Runner: system design

Status: approved

Related: [PRD](PRD.md) · [API and database design](API_AND_DB_DESIGN.md) · [Decisions](DECISIONS.md) · [User flow](USER_FLOW.md)

## 1. Goal

Run a graph of tasks in the right order, in parallel where possible, and keep the recorded state correct even when a task fails or a process dies. The [PRD](PRD.md) lists the full requirements.

The design must never allow:

- an execution that stays "running" forever
- a task that starts before its dependencies have succeeded
- a "succeeded" status when something failed or was skipped

## 2. Approaches considered

The main decision is where the task queue lives.

| | Approach | Advantage | Cost |
|---|---|---|---|
| **A (chosen)** | Postgres holds both state and queue; workers claim rows with `FOR UPDATE SKIP LOCKED` | Finishing a task and releasing the next ones is one transaction | We write claiming and crash recovery; lower throughput ceiling than Redis |
| B | Postgres holds state; BullMQ on Redis delivers jobs | Fast, with delays, priorities and rate limits built in | Two stores that cannot be updated in one transaction, so drift must be detected and repaired |
| C | In memory, inside the API process | Least code | A restart loses running work |

**Why A.** The brief requires that a failure never silently corrupts state. With A, "task finished" and "next tasks are ready" are saved together or not at all. BullMQ would not remove the hard part either: the dependency logic would still be ours. Tasks in a workflow system usually run for seconds to hours, so compute is the likely bottleneck, not the queue.

**When to move to B.** See section 7.

## 3. Architecture

```
React ──REST──> API ──────────> Postgres <────────── Worker x2
  ^              │                 │            (each runs up to 4 tasks)
  └─────SSE──────┘<─LISTEN/NOTIFY──┘
```

| Part | Responsibility |
|---|---|
| API (NestJS, Fastify) | Validates and stores pipelines, creates executions, serves reads, streams change events |
| Worker (NestJS, same codebase, separate entry point) | Claims and runs tasks, sends heartbeats, recovers abandoned tasks |
| Postgres | The only source of truth: definitions, executions, task state, queue |
| Web (React, Vite, served by nginx) | UI; nginx also proxies `/api`, so the browser uses one origin |

The API and worker are separate processes so that a worker can crash or scale without affecting the API.

## 4. Tasks

Every task is simulated. Its configuration is:

| Field | Meaning |
|---|---|
| `durationMs` | How long it runs, 0 to 300,000 |
| `outcome` | `succeed` or `fail` |
| `errorMessage` | The error reported when `outcome` is `fail` |

The engine only sees an interface, so real task types can be added without changing it:

```ts
interface TaskRunner {
  run(ctx: { config: TaskConfig; signal: AbortSignal; log(message: string): Promise<void> }): Promise<void>;
}
```

A runner resolves on success and throws on failure. It must stop when `signal` aborts.

## 5. Execution engine

### States

```
Task:       pending ──> ready ──> running ──> succeeded
               │          ^          ├──────> failed
               │          └──────────┤ (worker lost, attempts left)
               └──> skipped (a task upstream failed)

Execution:  queued ──> running ──> succeeded | failed
```

`succeeded`, `failed` and `skipped` are final.

### Creating an execution

One transaction inserts the execution as `queued` and copies its tasks. Tasks with no dependencies start as `ready`, the rest as `pending`.

### Claiming a task

```sql
UPDATE task_runs
SET status = 'running', attempt = attempt + 1, worker_id = $1,
    started_at = clock_timestamp(),
    lease_expires_at = clock_timestamp() + interval '15 seconds'
WHERE id = (
  SELECT id FROM task_runs
  WHERE status = 'ready'
  ORDER BY ready_at, id
  FOR UPDATE SKIP LOCKED
  LIMIT 1
)
RETURNING *;
```

The same transaction records a `task.started` event and moves the execution from `queued` to `running` if this is its first task. `SKIP LOCKED` lets workers claim different tasks without waiting for each other.

A worker with a free slot claims again immediately after a successful claim. When nothing is ready, it polls every 500 ms.

### Finishing a task

All of this happens in one `READ COMMITTED` transaction:

1. Lock the execution row with `SELECT ... FOR NO KEY UPDATE`. Other finishes wait, but claims can still record events.
2. Update the task to `succeeded` or `failed`, but only where `status = 'running'` and `attempt` and `worker_id` match this run. If no row matches, the result is stale: roll back and discard it.
3. On success, move each `pending` child to `ready` if all its dependencies have succeeded.
4. On failure, move every `pending` descendant to `skipped` and record the failed task's key in `blocked_by_key`.
5. If no task is `pending`, `ready` or `running`, close the execution: `failed` if any task failed, otherwise `succeeded`.
6. Insert an event for every change made above.
7. Send `NOTIFY`. Postgres delivers it only if the transaction commits.

**Why lock the execution row.** If two parents of one task finish at the same moment, each transaction could see the other parent as still running, and neither would release the child. The lock makes them take turns, and under `READ COMMITTED` the second one sees the first one's committed result.

**Lock order.** Finishing and recovery lock the execution before the task. Claiming locks the task first, but only ever a `ready` task, and finishing and recovery never lock `ready` tasks. The two orders therefore cannot deadlock.

### Event history

Every state change inserts a row into `events` **in the same transaction**. The history therefore can't miss a change that happened, or show one that didn't. Tasks' own log lines are stored there too.

Current state is still read from `executions` and `task_runs`; events are the record of how it got there. Rebuilding state from events (event sourcing) would add complexity with no benefit here.

### When a task fails

- Everything downstream is skipped.
- Independent branches keep running to the end, so their results are not wasted.
- The execution ends as `failed`.
- The task is **not** retried automatically. A task that reports an error would usually fail the same way again.

### When a worker dies

- A running task holds a 15-second lease, and its worker renews the lease every 5 seconds. All lease times use the database clock.
- Every 5 seconds, each worker looks for expired leases. For each one it locks the execution, checks again that the lease has expired, and then:
  - if fewer than 3 attempts were used, moves the task back to `ready`
  - otherwise marks it `failed` with `Worker stopped responding (3 attempts)` and applies the normal failure steps
- Each retry records a `task.requeued` event, so the user can see why a task restarted.
- If a heartbeat matches no row, or the worker cannot renew before its lease ends, the worker aborts the task and discards the result.

If at least one worker is alive with a free slot, an abandoned task restarts within about 20 seconds.

**Delivery guarantee.** A task may run more than once, but only one attempt's result is ever recorded. Real task types would need to be safe to repeat.

### Shutdown and database outages

- On `SIGTERM`, a worker stops claiming, aborts its tasks and puts them back in the queue, so another worker can pick them up straight away. This uses one attempt.
- No wait on the database is unlimited. A connection that stays silent for 8 seconds is closed, and Postgres drops a transaction left idle for 5 seconds. A worker that vanishes in the middle of a save therefore can't keep its lock and block recovery.
- While the database is unreachable, the API answers `503` and workers keep trying.
- If a result can't be saved, the worker stops renewing the lease and retries until it ends. After that, recovery takes over, so a task can't stay "running" forever.

## 6. Live updates

1. Every state change or new event sends a Postgres `NOTIFY` with the execution and pipeline ids.
2. The API holds one `LISTEN` connection and forwards each message to connected browsers over SSE.
3. The browser refetches the affected data through REST.

Events say only **that** something changed, never what the new state is. The screen always shows data read from Postgres.

Missed events are covered: when the browser reconnects, or its tab is shown again, it refetches everything on screen. If the API loses its `LISTEN` connection, it ends every stream and refuses new ones until it is back. The browser then shows that updates are paused, and reconnects.

**Why SSE.** Updates only flow from server to browser. WebSockets would add two-way messaging we don't need. Polling is simpler, but slower to react and wasteful when nothing changes.

## 7. Scaling path

| Pressure | Response |
|---|---|
| More tasks | Add workers; no code change |
| Tasks need real compute | Add a `TaskRunner` that submits a container job, for example to AWS Batch |
| The queue itself becomes the bottleneck, or we need priorities, delays or rate limits | Move delivery to BullMQ or SQS |

**How the move to a separate queue would work.** Workers get tasks through one interface, `TaskSource.claimNext(workerId)`. A BullMQ version would receive a task id from Redis and then claim that row in Postgres, so Postgres stays the source of truth and duplicate deliveries are harmless. It would also need a sweeper that re-publishes `ready` tasks whose message was lost. The dependency logic would not change.

Fair sharing between users is not handled: the queue is first come, first served.

## 8. Technology

| Area | Choice | Reason |
|---|---|---|
| Backend | NestJS 11 on Fastify, TypeScript | Clear module structure; one codebase for API and worker |
| Data access | Prisma 7, with raw SQL in the engine | Typed queries for ordinary reads; Prisma has no `SKIP LOCKED` API |
| `LISTEN` | `pg` client | Prisma does not support `LISTEN` |
| Frontend | React 19, Vite, TanStack Query, Tailwind | No need for server rendering |
| Graph | React Flow, read-only | Tasks are laid out in columns by dependency depth |
| Tests | Jest (backend), Vitest (frontend) | |

```
pipeline-runner/
  docker-compose.yml
  README.md
  docs/                    PRD, designs, decisions, user flow
  backend/                 API and worker
  frontend/
```

The backend layout and its rules are in [file structure](FILE_STRUCTURE.md).

## 9. Running it

`docker compose up` starts Postgres, a one-off migrate-and-seed step, the API, two workers and the web app at `http://localhost:8080`. No `.env` file or account is needed.

The seed can be run repeatedly. It creates 12 pipelines, one for each situation in the [demo guide](DEMO.md), and runs three of them once: a successful RNA-Seq example, one with four samples in parallel, and one where "Count genes" fails, so a skipped task and a surviving branch are visible at once. All domain-specific content lives in `examples.ts`; the engine is generic.

## 10. Testing

Engine tests run against a real Postgres, because the guarantees depend on its locking.

| Test | Proves |
|---|---|
| Two parents finish at the same time, repeated many times | The child is released exactly once |
| Independent tasks have overlapping run times | Work really is parallel |
| Parallel tasks: all slots in use, wide splits and joins, uneven branches, several failures at once | Branches run side by side and never affect each other |
| Many workers claim at once | No task is claimed twice |
| One branch fails | Descendants are skipped, the other branch finishes, the execution fails |
| A lease expires | The task is retried, and fails after 3 attempts |
| An old worker reports late | Its result is rejected, and no event is recorded |
| A worker's network goes silent in the middle of a save | Its lock is released and another worker finishes the task |
| The database goes silent | The API answers `503` in time and recovers |
| Events compared with final states | Every state change has a matching event |
| Random graphs with random failures | Every execution reaches a final state, and no task starts before its dependencies succeed |

Unit tests cover graph validation. API tests cover validation errors and the create, run and inspect flow. Frontend tests cover the pipeline form and status display.

Final manual check: kill a worker container mid-run and confirm that the execution completes.

## 11. Build order

1. Repository, Compose and database schema
2. Pipeline creation and validation
3. Engine: claim, finish, failure, recovery, with tests
4. Execution API and live events
5. UI: list, form, pipeline and execution pages
6. Seed, README and the final manual check

Each step is a small set of commits that leave the project working.
