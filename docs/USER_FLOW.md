# User flow

What the user does, which API calls that causes, and what happens behind them. All paths start with `/api/v1`. Request and response details are in [API and database design](API_AND_DB_DESIGN.md).

## 1. The whole journey

```mermaid
flowchart LR
  A[Pipelines list] -->|New pipeline| B[Form]
  B -->|Create pipeline| C[Pipeline page]
  A -->|Click a name| C
  A -->|Run| A
  C -->|Run| D[Execution page]
  A -->|Click a status| D
  C -->|Click a past execution| D
  D -->|Click a task| E[Task details]
  D -->|Run again| D
```

| Screen | Address | API calls when it opens |
|---|---|---|
| Pipelines list | `/` | `GET /pipelines` |
| New pipeline | `/pipelines/new` | None |
| Pipeline page | `/pipelines/:id` | `GET /pipelines/:id`, then `GET /pipelines/:id/executions` |
| Execution page | `/executions/:id` | `GET /executions/:id`, then `GET /executions/:id/events` |
| Every screen | | `GET /stream`, one connection that stays open for live updates |

## 2. Opening the app

1. The browser loads the page from nginx, which also forwards every `/api` request to the API.
2. The page calls `GET /pipelines` and shows each pipeline with the status of its latest execution.
3. It opens `GET /stream` and keeps it open. As soon as this connects, the page fetches its data once more, in case something changed in between.

On the first start there are already 12 example pipelines, and three of them have run once. The [demo guide](DEMO.md) describes each one.

## 3. Creating a pipeline

```mermaid
sequenceDiagram
  actor User
  participant Web as Browser
  participant API
  participant DB as Postgres

  User->>Web: Fills in the form
  Note over Web: The graph updates while typing. No API call yet.
  User->>Web: Create pipeline
  Web->>Web: Checks the fields
  Web->>API: POST /pipelines
  API->>API: Checks fields, unknown tasks and cycles
  API->>DB: Saves pipeline, tasks and dependencies together
  API-->>Web: 201 with the pipeline
  Web->>User: Opens the pipeline page
```

- **Add parallel task** creates a task that waits for the same tasks as the current one, so both start together. **Add next task** creates one that waits for the current one.
- To join branches, tick each of them under "Starts after".
- A line under each task says when it starts and which tasks start with it.
- The user never types a task key. The browser makes it from the name: "Count genes" becomes `count-genes`.
- A task that would cause a cycle can't be ticked under "Starts after". It is shown as "runs later".

| If this is wrong | The user sees |
|---|---|
| A field is empty or out of range | A message at that field. Nothing is sent. |
| The name is already used (`409`) | A message at the name field. The form keeps everything. |
| The server can't be reached | A message next to the button. The form keeps everything. |

## 4. Running a pipeline

This is the main flow.

```mermaid
sequenceDiagram
  actor User
  participant Web as Browser
  participant API
  participant DB as Postgres
  participant Worker

  User->>Web: Run
  Web->>API: POST /pipelines/:id/executions
  API->>DB: One transaction: execution is queued, tasks are copied,<br/>tasks without dependencies are ready
  API-->>Web: 202 with the execution id
  Web->>User: Opens the execution page
  Web->>API: GET /executions/:id and GET /executions/:id/events

  loop Until every task is done
    Worker->>DB: Takes the task that has been ready longest
    DB-->>API: NOTIFY: this execution changed
    API-->>Web: SSE: execution.changed
    Web->>API: Fetches the execution and its events again
    Worker->>Worker: Runs the task and renews its lease every 5 seconds
    Worker->>DB: One transaction: saves the result and releases the next tasks
    DB-->>API: NOTIFY: this execution changed
    API-->>Web: SSE: execution.changed
    Web->>API: Fetches the execution and its events again
  end
```

1. **`POST /pipelines/:id/executions`** has no body. It answers `202`, which means "saved, and will run", not "finished". The Run button is disabled until the answer arrives, to prevent double clicks.
2. **The API never talks to a worker.** It only saves rows. Workers look for `ready` rows themselves, every half second when idle.
3. **Tasks that don't depend on each other run at the same time**, up to 8 at once: two workers with four slots each.
4. **The page updates itself.** The live message contains only ids. The page then fetches the real data.

From the list page, Run does the same but stays on the list, where the status changes from Queued to Running to Done.

### Example: RNA-Seq analysis

| Time | What runs | Why |
|---|---|---|
| 0 s | Quality check | It depends on nothing |
| 3 s | Trim | Quality check is done |
| 7 s | Align | Trim is done |
| 15 s | Count genes **and** Align stats | Both were only waiting for Align |
| 21 s | Report | It needs both, and Count genes takes longer |
| 24 s | Finished: Done | No task is left |

Real times are slightly longer, because each step includes a moment for saving and claiming.

## 5. When a task fails

In "RNA-Seq (bad sample)", Count genes fails.

```mermaid
sequenceDiagram
  participant Worker
  participant DB as Postgres
  participant API
  participant Web as Browser

  Worker->>Worker: Count genes fails: out of memory
  Worker->>DB: One transaction: Count genes is failed, Report is skipped
  DB-->>API: NOTIFY
  API-->>Web: SSE: execution.changed
  Web->>API: Fetches the execution again
  Note over Worker: Align stats was already running and finishes normally
  Worker->>DB: Align stats is done. No task is left, so the execution is failed.
```

The user sees Count genes in red with its error, Report as "Skipped" with "Count genes failed" under it, and Align stats as done.

The API still answers `200` here. The *request* worked; the *task* failed. The failure is in the task's `status` and `errorMessage`.

## 6. Inspecting a task

The user clicks a task in the graph or the table. **No new API call is made**, because `GET /executions/:id` already contains every task.

- The panel shows its state, attempt, start time, duration, what it waited for, and the error if there is one.
- The timeline shows only this task's events.
- The address changes to `/executions/:id?task=count-genes`, so the link can be shared.

## 7. When something breaks

| What happens | What the system does | What the user sees |
|---|---|---|
| A worker dies during a task | Its lease ends after at most 15 seconds. Another worker puts the task back and runs it again, up to 3 attempts. | The task goes from Running to Queued to Running. The timeline says its worker stopped responding. |
| The live connection breaks | The browser tries again every 2 seconds and fetches everything when it is back | A yellow bar: "Live updates are paused. Reconnecting…" |
| The database doesn't answer | The API answers `503`. Workers keep trying, and continue when it is back. | A message that the database isn't answering |
| The tab is hidden | The browser closes the live connection | Nothing. Fresh data is loaded when the tab is shown again. |
| A page's code can't be loaded | | "This page didn't load", with a "Try again" button |
| The address doesn't exist | The API answers `404` | "Pipeline not found" or "Execution not found" |

## 8. Which code handles each call

| Call | Backend code | Used by |
|---|---|---|
| `GET /pipelines` | [pipelines.service.ts](../backend/src/modules/pipelines/pipelines.service.ts) `findAll` | List page |
| `POST /pipelines` | [pipelines.service.ts](../backend/src/modules/pipelines/pipelines.service.ts) `create` | Form |
| `GET /pipelines/:id` | [pipelines.service.ts](../backend/src/modules/pipelines/pipelines.service.ts) `findOne` | Pipeline page |
| `POST /pipelines/:id/executions` | [executions.service.ts](../backend/src/modules/executions/executions.service.ts) `queue` | Run and Run again |
| `GET /pipelines/:id/executions` | [executions.service.ts](../backend/src/modules/executions/executions.service.ts) | Pipeline page |
| `GET /executions/:id` | [executions.service.ts](../backend/src/modules/executions/executions.service.ts) `findOne` | Execution page |
| `GET /executions/:id/events` | [executions.service.ts](../backend/src/modules/executions/executions.service.ts) `findEvents` | Execution page |
| `GET /stream` | [stream.controller.ts](../backend/src/modules/stream/stream.controller.ts) | Every page |
| `GET /health` | [health.controller.ts](../backend/src/modules/health/health.controller.ts) | Docker, not the user |

Running the tasks is not an API call. It happens in the workers: [worker-loop.service.ts](../backend/src/modules/engine/services/worker-loop.service.ts) takes and runs tasks, and [engine.repository.ts](../backend/src/modules/engine/repositories/engine.repository.ts) saves every change. In the browser, [queries.ts](../frontend/src/api/queries.ts) lists all calls and [live-updates.ts](../frontend/src/api/live-updates.ts) handles the live connection.
