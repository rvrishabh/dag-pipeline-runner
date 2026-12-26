# Decisions

What was decided, why, what it costs, and how the choice was made. The [system design](SYSTEM_DESIGN.md) explains how each part works in detail.

## How decisions were made

The brief sets four hard limits, and every option was checked against them in this order:

1. **A failure must never silently corrupt state.** This one wins every conflict.
2. Tasks run in the right order, and in parallel where possible.
3. The screen stays current without a refresh.
4. Everything starts with one command on one machine.

When several options passed, the simplest one won, as long as there was a known way to grow from it later. The requirements and design were written before any code. Claims about correctness were then tested, and the tests themselves were tested by breaking the engine on purpose.

## Summary

| # | Decision | Main cost |
|---|---|---|
| 1 | [Postgres is also the task queue](#1-postgres-is-also-the-task-queue) | We wrote claiming and recovery ourselves |
| 2 | [Workers run separately from the API](#2-workers-run-separately-from-the-api) | More processes |
| 3 | [Leases detect dead workers](#3-leases-detect-dead-workers) | A task can run twice |
| 4 | [One lock per execution when a task finishes](#4-one-lock-per-execution-when-a-task-finishes) | Tasks of one execution finish one at a time |
| 5 | [A failed task skips what depends on it, without a retry](#5-a-failed-task-skips-what-depends-on-it-without-a-retry) | Temporary errors need a manual re-run |
| 6 | [Each execution copies its pipeline](#6-each-execution-copies-its-pipeline) | Duplicated rows |
| 7 | [History is saved together with the change](#7-history-is-saved-together-with-the-change) | One more table to write to |
| 8 | [Live updates say "something changed", nothing more](#8-live-updates-say-something-changed-nothing-more) | One extra request per change |
| 9 | [Tasks are simulated](#9-tasks-are-simulated) | No real work is done yet |
| 10 | [NestJS on Fastify, one codebase for API and workers](#10-nestjs-on-fastify-one-codebase-for-api-and-workers) | More structure than a small app needs |
| 11 | [Prisma for ordinary queries, raw SQL in the engine](#11-prisma-for-ordinary-queries-raw-sql-in-the-engine) | Two styles of data access |
| 12 | [React as a plain single-page app](#12-react-as-a-plain-single-page-app) | No server rendering |
| 13 | [Pipelines are created in a form, not drawn](#13-pipelines-are-created-in-a-form-not-drawn) | Less visual than drag and drop |
| 14 | [Engine tests use a real Postgres](#14-engine-tests-use-a-real-postgres) | Slower than fakes |
| 15 | [Every wait on the database has a limit](#15-every-wait-on-the-database-has-a-limit) | A very slow query is stopped |
| 16 | [Small scope on purpose](#16-small-scope-on-purpose) | No login, editing or cancelling |

After the decisions: [security and warning fixes](#security-and-warning-fixes) and [problems found by trying to break the app](#problems-found-by-trying-to-break-the-app).

---

## 1. Postgres is also the task queue

**Decision.** Tasks waiting to run are rows with status `ready`. Workers take them with `FOR UPDATE SKIP LOCKED`, which gives each worker a different row without waiting.

| Option | Good | Bad |
|---|---|---|
| **A. Postgres only (chosen)** | "Task finished" and "next tasks are ready" are saved together or not at all | We write claiming and recovery; slower than Redis at the limit |
| B. Postgres and BullMQ on Redis | Fast; delays, priorities and rate limits are built in | Two stores can disagree after a crash, so we would need code to find and repair that |
| C. In memory, inside the API | Least code | A restart loses all running work |

**Why.** C fails the first limit. B was attractive for scale, but it does not remove the hard part, which is deciding when a task may start. It also adds a new way to fail: the process can die after saving to Postgres and before telling Redis.

**Trade-off.** Lower maximum throughput, and no ready-made queue dashboard. In a quick check on a laptop, two workers finished about 900 zero-second tasks per second. Real pipeline tasks take seconds to hours, so computing power will run out long before the queue does.

**When to change it.** When the queue becomes the bottleneck, or we need priorities or rate limits. Workers get tasks through the `TaskSource` interface, so BullMQ can deliver task ids while Postgres stays the source of truth.

## 2. Workers run separately from the API

**Decision.** The API only saves and reads. Two worker processes run the tasks, up to four at a time each.

**Options.** Run tasks inside the API process, or separately.

**Why.** A task that crashes its process must not take the website down. Workers can also be added without touching the API: `docker compose up --scale worker=6`.

**Trade-off.** More processes to run and watch. Docker Compose hides this locally.

## 3. Leases detect dead workers

**Decision.** A worker owns a task for 15 seconds and renews that every 5 seconds. If renewals stop, any other worker takes the task back. After 3 attempts the task is marked failed.

**Options.** A central coordinator that watches workers; a lock held by an open database connection; or leases.

**Why.** A coordinator is one more thing that can die. A connection-based lock would tie up one connection per task and be lost on any network blip. With leases, every worker can do the recovery, so none is special.

**How the numbers were chosen.** A worker can miss two renewals before it loses a task, so a short pause does no harm. A task from a dead worker restarts within about 20 seconds. Shorter leases would recover faster but give more false alarms.

**Trade-off.** A task can run twice: a frozen worker may wake up after its task was given away. Its late result is rejected, because the attempt number and worker no longer match. Only one result is ever saved, but real tasks must be safe to repeat.

## 4. One lock per execution when a task finishes

**Decision.** Saving a result first locks that execution's row.

**Why.** Suppose A and B must both finish before C, and they finish at the same moment. Without the lock, each save sees the other task as still running, so neither releases C, and the execution hangs forever. With the lock they take turns, and the second one sees the first one's result.

**Trade-off.** Tasks of the *same* execution are saved one after another. Each save takes milliseconds, and different executions don't affect each other.

**How it was checked.** Removing the lock on purpose made several tests fail, including the one for this exact case.

## 5. A failed task skips what depends on it, without a retry

**Decision.** If a task reports an error, everything that needs it is marked `skipped`. Other branches still finish, and the execution ends as `failed`.

**Options.** Stop everything at the first failure; retry automatically; or carry on where possible.

**Why.** Results from other branches may have taken hours, so throwing them away is wasteful. A task that reports an error, such as "out of memory", would usually fail the same way again. A *worker* dying is different: that is not the task's fault, so it is retried.

**Trade-off.** A temporary error, such as a network problem inside a task, needs a manual re-run of the whole pipeline. A retry setting per task would be the next step.

## 6. Each execution copies its pipeline

**Decision.** Starting an execution copies its tasks and dependencies into its own rows.

**Options.** Point to the pipeline, keep numbered pipeline versions, or copy.

**Why.** An old execution must always show what really ran, even if pipelines become editable later. Copying is simpler than versions, and it gives each execution its own task rows, which are needed for status anyway.

**Trade-off.** Some repeated data: at most 50 small rows per execution.

## 7. History is saved together with the change

**Decision.** Every state change also adds a row to `events`, in the same transaction. The timeline on the execution page shows them.

**Options.** No history, log files, or full event sourcing, where the current state is calculated from the events.

**Why.** Users need to see *why* a task was skipped or restarted. Because both are saved together, the history can't disagree with the state. Event sourcing would make every read harder for no benefit here.

**Trade-off.** One more table to write to, and it grows over time. A real system would remove old events.

## 8. Live updates say "something changed", nothing more

**Decision.** The server sends the browser the ids of what changed, over Server-Sent Events (SSE). The browser then fetches the current data through the normal API.

| Option | Why not |
|---|---|
| Polling | Slow to react, and wasteful when nothing happens |
| WebSockets | Two-way, but updates only go one way; more to build |
| Sending the new data in the message | A late or missing message would leave the screen wrong |

**Why.** A lost, late or repeated message can't show wrong data, because the data never comes from the message. After any reconnection, the browser simply fetches everything on screen again.

**Trade-off.** One extra request per change. During a burst, changes are grouped so the server isn't flooded. Each visible tab keeps one connection open; hidden tabs close theirs.

## 9. Tasks are simulated

**Decision.** A task waits for a set time, then succeeds or fails as configured. It sits behind a `TaskRunner` interface.

**Options.** Run shell commands, run containers, or simulate.

**Why.** The brief is about running the workflow, not about the work itself. Running commands typed into a web form would be a security hole without login and isolation. Simulated failures can also be shown on demand.

**Trade-off.** No real work happens yet. A real version would add a runner that starts containers, without changing the engine.

## 10. NestJS on Fastify, one codebase for API and workers

**Decision.** One backend project with two entry points: `main.ts` for the API and `worker.ts` for workers.

**Why.** NestJS gives a clear, familiar module structure and easy testing. Both processes share the same types and database code, so they can't drift apart. Fastify is the faster of the two HTTP servers NestJS supports.

**Trade-off.** More files and concepts than a tiny Express app would need. That is worth it for a project a team would extend.

## 11. Prisma for ordinary queries, raw SQL in the engine

**Decision.** Prisma handles creating and reading. Claiming, finishing and recovery are written in SQL, all in one file: [engine.repository.ts](../backend/src/modules/engine/repositories/engine.repository.ts).

**Why.** Prisma gives typed results and migrations, but it has no way to say `SKIP LOCKED`. The engine's correctness depends on the exact SQL, so it is better to see it than to hide it.

**Trade-off.** Two styles, and the SQL isn't type-checked. The engine tests cover that gap.

## 12. React as a plain single-page app

**Decision.** React, Vite and TanStack Query, served as static files by nginx. nginx also forwards `/api`, so the browser talks to one address.

**Options.** Next.js, or a plain React app.

**Why.** Every page shows live data for one user, so rendering on the server gains nothing. TanStack Query already does caching and refetching, which is exactly what decision 8 needs.

**Trade-off.** The first page needs JavaScript before it shows anything. Pages with a graph load their code only when opened, to keep that first load small.

## 13. Pipelines are created in a form, not drawn

**Decision.** Tasks are added in a form, with checkboxes for "starts after". "Add parallel task" and "Add next task" set those checkboxes for the common cases. A graph above the form updates while you type.

**Options.** A drag-and-drop editor, a JSON or YAML text box, or a form.

**Why.** A form works with a keyboard and on a phone, and can explain errors next to the field. It also can't create a cycle, because tasks that would cause one can't be ticked. The server checks for cycles as well, because requests don't have to come from the form.

**What changed after trying it.** Tasks could always run in parallel, but nothing on the screen said so, and it looked impossible. The two buttons, a line saying what each task starts with, and an example with four parallel samples were added.

**Trade-off.** Large pipelines are easier to draw than to fill in.

## 14. Engine tests use a real Postgres

**Decision.** Tests start a real, temporary Postgres. No setup is needed.

**Why.** The engine is correct because of how Postgres locks rows. A fake database would pass every test and prove nothing.

**How we know the tests work.** The engine was broken on purpose in six ways, for example by accepting late results, and later each new fix was removed in turn. The tests caught every one.

**Trade-off.** The backend tests take about 20 seconds instead of one or two.

## 15. Every wait on the database has a limit

**Decision.** A connection that gets no answer for 8 seconds is closed. Postgres stops any statement after 8 seconds, and drops a transaction left idle for 5 seconds. If the database can't be reached, the API answers `503` with a clear message.

**Why.** Without limits, a frozen database made requests hang forever. Worse, a worker that vanished in the middle of a save kept its lock, so nobody could recover that execution.

**How it was chosen.** The database driver has a simpler setting, `query_timeout`. It was rejected, because it leaves the timed-out connection open. That connection could then be reused halfway through an old transaction. Closing it is the safe option. The limit is 8 seconds because the browser gives up after 10.

**Trade-off.** A query that really needs more than 8 seconds would be stopped. Every query here takes milliseconds.

## 16. Small scope on purpose

**Decision.** No login, no editing, deleting, cancelling or scheduling of pipelines, and no cloud deployment.

**Why.** The brief doesn't ask for them. The time went into the part it does stress: correct state when things fail.

**Trade-off.** The app must stay on a private machine: anyone who can open the page can run pipelines. Login would come first before any shared use.

**Known limits.** The queue is first come, first served, so one big pipeline can delay others. The history shows the latest 50 executions. If the answer to a "Run" request is lost on the way back, clicking again starts a second execution.

---

## Security and warning fixes

`npm audit` reported **23 vulnerabilities in the backend (4 high, 19 moderate)** and none in the frontend. Installing, building and starting also printed several warnings. All of the ones below are now gone, and `npm audit` reports 0 for both projects.

None of the 23 was reachable by a user of this app. They were in command-line, build and test tools. They were fixed anyway: a clean report means a new, real problem will stand out.

### Vulnerabilities

| Problem | Where it came from | Fix |
|---|---|---|
| `mysql2` (high): SQL injection in one database mode | Inside Prisma's command-line tool, which supports MySQL. We only use Postgres. | Forced to 3.27 or later |
| `effect` (high): a slow pattern can freeze the process | Inside Prisma's configuration loader | Forced to 3.22.6 or later |
| `glob` and `minimatch` (moderate): hostile patterns can make them very slow, or get around their limits | Test runner, and the NestJS command-line tool | Forced to patched versions; the NestJS tool was removed |

**Why "forced".** Prisma and Jest ask for the old versions themselves, so updating them doesn't help. npm's `overrides` setting replaces only the inner package.

**What was rejected.** `npm audit fix --force` proposed Prisma 8, a major change in which the matching client package doesn't exist yet, and an older Jest. That is a large risk for problems we can't be hit by.

**Trade-off.** We now run combinations their authors didn't test. The full test suite, a coverage run, the database migrations and the Docker build were repeated to check them. The overrides should be deleted once Prisma and Jest update.

**The NestJS command-line tool** was removed completely. It was only used to call the TypeScript compiler, which the build now does directly. That also removed webpack and dozens of other packages.

### Warnings

| Warning | Fix |
|---|---|
| Packages want to run scripts during installation | Each one was reviewed. Prisma's engine and the test Postgres are allowed because they need it. The rest are refused, including `@scarf/scarf`, which reports usage data to a third party. |
| Deprecated packages during installation | Gone with the changes above |
| JavaScript file larger than 500 kB | Pages load their code when opened. The first load fell from 206 kB to 117 kB, compressed. |
| Postgres: "trust" authentication for local connections | A password is now needed for every connection, even inside the container |
| Postgres: no system locales found | Switched from the Alpine image to the standard one, which is about 48 MB larger to download |
| Postgres: "duplicate key" errors on every restart | The step that creates the examples now looks for existing ones first |
| npm: "using --force" in the Docker build | The npm cache is now deleted without that option |

Two messages are hidden, not fixed, because they are only information: Node's note that the test runner uses an experimental feature, and a note inside React Flow about a compiler this app doesn't use. Only these two are filtered, so any new warning still appears.

## Problems found by trying to break the app

After building, and again after the fixes above, the running app was attacked on purpose. These are the real problems that turned up.

| What was done | What went wrong | Fix |
|---|---|---|
| Ran the database in another time zone | Times were 5.5 hours off | Connections always use UTC; the tests now run in a different time zone |
| Restarted the API while a page was open | The page stayed out of date for over 25 seconds | Failed connections are noticed sooner; it now takes about 2 seconds |
| Froze the database | Requests never got an answer | Decision 15 |
| Cut a worker's network in the middle of a save | Its lock blocked recovery, so the execution was stuck | Decision 15 |
| Stopped the database | The API said "Something went wrong" (`500`) | It now says the database isn't answering (`503`) |
| Read the live-update code again | It kept a little memory every 10 seconds, about 4 MB a day | The connection check was rewritten |
| Cut only the API's own connection for live updates | Open pages still looked live while changes were being missed | The live connection now ends, so the page shows that updates are paused and catches up |
| Stopped the web server, then opened a page | Splitting the code made it possible for a page to fail to load | A clear message with a "Try again" button |

What held up without changes:

- 400 executions of 50 tasks queued at once: every request was accepted.
- 60 executions while a worker was killed, the database was restarted hard and the API was restarted: all ended in the right state.
- A worker frozen for 18 seconds and then woken: its late results were rejected.
- After each round, the database was checked: no task had started before its dependencies finished, none had succeeded twice, and the history matched the state.
