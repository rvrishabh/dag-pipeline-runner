# Pipeline Runner

Define a pipeline as a graph of tasks, run it with one click, and watch each task live. Tasks run in dependency order, and in parallel where possible.

![An execution with one failed task, one skipped task, and lanes showing when each task ran](docs/execution.png)

## Run it

You need Docker with Compose. From this folder:

```bash
docker compose up
```

Open <http://localhost:8080>. The first start takes a minute or two to build. It creates 12 example pipelines, one for each situation, and runs three of them. API docs are at <http://localhost:8080/api/docs>.

- If port 8080 is taken: `WEB_PORT=9000 docker compose up`
- To remove everything, including saved data: `docker compose down -v`

**Without Docker** (Node 24.9 or later): `npm run setup`, then `npm start`. This downloads and runs a real Postgres in `.data/`.

## One-minute demo

1. Open **Variant calling (4 samples)** and run it. Four samples run in parallel, and "Merge variants" waits for all of them.
2. Open the latest execution of **RNA-Seq (bad sample)**. "Count genes" failed, "Report" was skipped because of it, and "Align stats" still finished.
3. Create your own: **New pipeline**, then **Add parallel task** for a task that runs at the same time, or **Add next task** for one that waits.
4. Run a pipeline and kill a worker while a task is running:

   ```bash
   docker kill pipeline-runner-worker-1
   ```

   If that worker had the task, the other one restarts it within about 20 seconds, and the timeline says why. Run `docker compose up -d` to bring the worker back.

The [demo guide](docs/DEMO.md) lists every example and what to look for.

## How it works

```
React ──REST──> API ──────────> Postgres <────────── Worker x2
  ^              │                 │            (each runs up to 4 tasks)
  └─────SSE──────┘<─LISTEN/NOTIFY──┘
```

- **Postgres** holds the pipelines, the state of every execution, and the task queue.
- **Workers** claim ready tasks with `FOR UPDATE SKIP LOCKED`, so no two workers get the same one.
- **Finishing a task** saves its result, releases or skips later tasks, closes the execution and records the events, all in one transaction.
- **The browser** is told only that something changed, then fetches the current state.

| Document | Contents |
|---|---|
| [Requirements](docs/PRD.md) | What it does, and what is out of scope |
| [System design](docs/SYSTEM_DESIGN.md) | Execution engine, failure handling, scaling |
| [API and database](docs/API_AND_DB_DESIGN.md) | Tables, endpoints, errors |
| [File structure](docs/FILE_STRUCTURE.md) | Where code goes, and why |
| [Decisions](docs/DECISIONS.md) | Every decision with its tradeoffs, warnings fixed, and problems found by trying to break the app |
| [Demo guide](docs/DEMO.md) | Every example pipeline, and how to present the app |
| [User flow](docs/USER_FLOW.md) | What the user does and which API calls follow |

A good place to start reading code is [engine.repository.ts](backend/src/modules/engine/repositories/engine.repository.ts), which holds every state change of a running execution.

## Decisions and tradeoffs

The main ones. [Decisions](docs/DECISIONS.md) has the full list, with the options that were rejected.

| Decision | Why | Cost |
|---|---|---|
| Postgres as the queue, not Redis with BullMQ | "Task finished" and "next tasks ready" are saved together or not at all. Two stores could disagree after a crash. | We wrote claiming and crash recovery ourselves, and throughput is lower than Redis |
| Workers separate from the API | A worker can crash or be added without affecting the API | More processes to run |
| Leases for crash recovery | No coordinator is needed: any worker can take over an abandoned task | A task may run twice, though only one result is kept. Real tasks must be safe to repeat. |
| No automatic retry when a task reports an error | It would usually fail the same way again | A temporary error needs a manual re-run |
| Server-Sent Events, not WebSockets or polling | Updates only flow one way, and browsers reconnect easily | One open connection per visible tab |
| Each execution copies its pipeline | Past executions can't change, even if editing is added later | Some duplicated rows |
| An event history next to the current state | Shows how an execution got here, while reads stay simple | One more table to write to |
| Simulated tasks behind a `TaskRunner` interface | Safe to run, and failures are easy to show | No real work is done yet |

## When things go wrong

| Situation | What happens |
|---|---|
| A task fails | Everything that depends on it is skipped, other branches finish, and the execution is marked failed |
| A worker crashes | Another worker retries its tasks, up to 3 attempts in total, then marks them failed |
| A worker is stopped normally | It puts its tasks back in the queue at once |
| A slow worker reports after losing its task | The result is rejected |
| The database restarts or stops answering | The API answers `503` instead of hanging. The API and workers reconnect and carry on. |
| The browser loses its connection | A banner appears, and the page catches up on reconnection |

## Tests

```bash
npm run setup
npm test
```

The engine tests use a real Postgres, because its locking is what makes the engine correct. They include parents that finish at the same moment, workers that die, late results, up to 48 parallel branches, a network that goes silent, and random graphs compared with independently calculated answers. No database setup is needed.

`npm run check` runs the type checks and linters.

## Limits and next steps

- **Left out on purpose:** login, editing or deleting pipelines, cancelling, scheduling, and real commands. The brief doesn't ask for them.
- **The queue is first come, first served.** One large pipeline can delay others. Next step: fair sharing between users.
- **Lists aren't paginated.** History shows the latest 50 executions.
- **Scaling:** add workers first (`docker compose up --scale worker=6`). If the queue itself becomes the bottleneck, workers can get tasks from BullMQ or SQS through the `TaskSource` interface, with Postgres still holding the truth. See [the scaling path](docs/SYSTEM_DESIGN.md#7-scaling-path).
