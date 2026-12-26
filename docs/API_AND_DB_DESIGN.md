# Pipeline Runner: API and database design

Status: approved

Related: [PRD](PRD.md) · [System design](SYSTEM_DESIGN.md)

# Part 1: Database

PostgreSQL holds the definitions, the execution state and the task queue. Ids are UUIDs unless noted, and times are `timestamptz`.

## 1. Tables at a glance

```mermaid
erDiagram
  pipelines ||--|{ pipeline_tasks : has
  pipeline_tasks ||--o{ pipeline_task_dependencies : "depends on"
  pipelines ||--o{ executions : "is run as"
  executions ||--|{ task_runs : has
  task_runs ||--o{ task_run_dependencies : "depends on"
  executions ||--|{ events : records
  task_runs |o--o{ events : "is about"
```

The first group (`pipelines`, `pipeline_tasks`, `pipeline_task_dependencies`) is the **definition**. The second group is the **history** of what ran.

Creating an execution copies the tasks and dependencies into the second group. Each execution is then a complete record, so adding pipeline editing later cannot change old results.

## 2. Definition tables

**`pipelines`**

| Column | Type | Rules |
|---|---|---|
| `id` | uuid | Primary key |
| `name` | text | Required, unique |
| `description` | text | Optional |
| `created_at` | timestamptz | Required |

**`pipeline_tasks`**

| Column | Type | Rules |
|---|---|---|
| `id` | uuid | Primary key |
| `pipeline_id` | uuid | References `pipelines` |
| `position` | integer | The order the user listed the tasks in |
| `key` | text | Required; unique with `pipeline_id` |
| `name` | text | Required |
| `config` | jsonb | Required; see section 6 |

`config` is JSON because its fields depend on the kind of task. The database never needs to search inside it.

**`pipeline_task_dependencies`**

| Column | Type | Rules |
|---|---|---|
| `task_id` | uuid | References `pipeline_tasks` |
| `depends_on_task_id` | uuid | References `pipeline_tasks`; must differ from `task_id` |

The primary key is both columns, which prevents duplicates. The API checks that both tasks belong to the same pipeline and that there is no cycle.

## 3. Execution tables

**`executions`**

| Column | Type | Rules |
|---|---|---|
| `id` | uuid | Primary key |
| `pipeline_id` | uuid | References `pipelines` |
| `status` | enum | `queued`, `running`, `succeeded`, `failed` |
| `created_at` | timestamptz | When it was queued |
| `started_at` | timestamptz | When its first task started |
| `finished_at` | timestamptz | When it reached a final state |

**`task_runs`** (also the queue)

| Column | Type | Rules |
|---|---|---|
| `id` | uuid | Primary key |
| `execution_id` | uuid | References `executions` |
| `position`, `key`, `name`, `config` | integer, text, text, jsonb | Copied from the definition; `key` is unique with `execution_id` |
| `status` | enum | `pending`, `ready`, `running`, `succeeded`, `failed`, `skipped` |
| `attempt` | integer | Starts at 0; goes up by 1 on each claim |
| `worker_id` | text | Set only while running |
| `lease_expires_at` | timestamptz | Set only while running |
| `ready_at` | timestamptz | When it last became ready |
| `started_at` | timestamptz | When the latest attempt started |
| `finished_at` | timestamptz | When it succeeded or failed |
| `error_message` | text | Set when failed |
| `blocked_by_key` | text | Set when skipped: the failed task that caused it |

A check constraint enforces that `lease_expires_at` and `worker_id` are set exactly when `status` is `running`.

**`task_run_dependencies`**: `task_run_id` and `depends_on_task_run_id`, both referencing `task_runs`. Together they form the primary key.

**`events`** (append-only: rows are never changed or deleted)

| Column | Type | Rules |
|---|---|---|
| `id` | bigint | Primary key, auto-increment; gives the display order |
| `execution_id` | uuid | References `executions` |
| `task_run_id` | uuid | References `task_runs`; empty for events about the whole execution |
| `attempt` | integer | The task's attempt number; empty for execution events |
| `type` | text | See below |
| `message` | text | Required; readable text such as `Count genes failed: Out of memory` |
| `created_at` | timestamptz | Required |

| About | Event types |
|---|---|
| Execution | `execution.queued`, `execution.started`, `execution.succeeded`, `execution.failed` |
| Task | `task.ready`, `task.started`, `task.succeeded`, `task.failed`, `task.skipped`, `task.requeued` |
| Task output | `task.log` |

Each state-change event is inserted in the same transaction as the change itself. The current state is always read from `executions` and `task_runs`, never worked out from events.

## 4. Indexes

| Index | Used for |
|---|---|
| `task_runs (ready_at, id) WHERE status = 'ready'` | Claiming the next task; stays small because it holds only waiting work |
| `task_runs (lease_expires_at) WHERE status = 'running'` | Finding tasks whose worker died |
| `task_runs (execution_id, key)` unique | Loading an execution |
| `task_run_dependencies (depends_on_task_run_id)` | Finding a finished task's children |
| `events (execution_id, id)` | Showing the timeline in order |
| `executions (pipeline_id, created_at DESC)` | Latest execution and history |

The claim, finish and recovery steps are described in the [system design](SYSTEM_DESIGN.md).

# Part 2: API

REST with JSON under `/api/v1`. Interactive docs are at `/api/docs`.

| Method and path | Purpose | Success |
|---|---|---|
| `POST /pipelines` | Create a pipeline | `201` |
| `GET /pipelines` | List pipelines with their latest execution | `200` |
| `GET /pipelines/:id` | One pipeline with its tasks | `200` |
| `POST /pipelines/:id/executions` | Queue an execution | `202` |
| `GET /pipelines/:id/executions` | The latest 50 executions, newest first | `200` |
| `GET /executions/:id` | One execution with its tasks | `200` |
| `GET /executions/:id/events` | The execution's timeline | `200` |
| `GET /stream` | Live change notifications (SSE) | `200` or `503` |
| `GET /health` | API and database check | `200` or `503` |

## 5. Create a pipeline

`POST /pipelines`

```json
{
  "name": "RNA-Seq analysis",
  "description": "Quality check to final report",
  "tasks": [
    {
      "key": "align",
      "name": "Align",
      "config": { "durationMs": 8000, "outcome": "succeed" },
      "dependsOn": []
    },
    {
      "key": "count-genes",
      "name": "Count genes",
      "config": { "durationMs": 2000, "outcome": "fail", "errorMessage": "Out of memory" },
      "dependsOn": ["align"]
    }
  ]
}
```

The response is the saved pipeline, in the same shape as `GET /pipelines/:id`: the fields above plus `id` and `createdAt`.

## 6. Validation

| Field | Rule |
|---|---|
| `name` | 1 to 100 characters, unique |
| `description` | Optional, up to 500 characters |
| `tasks` | 1 to 50 |
| `tasks[].key` | Lowercase letters, digits and hyphens; up to 50 characters; unique in the pipeline |
| `tasks[].name` | 1 to 100 characters |
| `tasks[].config.durationMs` | Integer, 0 to 300,000 |
| `tasks[].config.outcome` | `succeed` or `fail` |
| `tasks[].config.errorMessage` | Up to 500 characters; required when `outcome` is `fail` |
| `tasks[].dependsOn` | Keys of other tasks in this pipeline; no duplicates; no cycle |

## 7. List pipelines

`GET /pipelines`

```json
[
  {
    "id": "5b0c…",
    "name": "RNA-Seq analysis",
    "description": "Quality check to final report",
    "taskCount": 6,
    "createdAt": "2027-01-04T10:00:00.000Z",
    "latestExecution": {
      "id": "9f3a…",
      "status": "running",
      "createdAt": "2027-01-04T10:02:00.000Z",
      "startedAt": "2027-01-04T10:02:01.000Z",
      "finishedAt": null
    }
  }
]
```

`latestExecution` is `null` if the pipeline has never run. The list is not paginated, which is acceptable for one local user.

## 8. Queue an execution

`POST /pipelines/:id/executions`, with no body.

```json
{ "id": "9f3a…", "pipelineId": "5b0c…", "status": "queued", "createdAt": "2027-01-04T10:02:00.000Z" }
```

`202 Accepted` means the work was saved and will run, not that it has finished. Every call creates a new execution. The UI disables the Run button while a request is in progress, to avoid accidental double clicks.

## 9. Inspect an execution

`GET /executions/:id`

```json
{
  "id": "9f3a…",
  "pipelineId": "5b0c…",
  "pipelineName": "RNA-Seq (bad sample)",
  "status": "failed",
  "createdAt": "2027-01-04T10:02:00.000Z",
  "startedAt": "2027-01-04T10:02:01.000Z",
  "finishedAt": "2027-01-04T10:02:21.000Z",
  "tasks": [
    {
      "id": "c41d…",
      "key": "count-genes",
      "name": "Count genes",
      "status": "failed",
      "attempt": 1,
      "startedAt": "2027-01-04T10:02:16.000Z",
      "finishedAt": "2027-01-04T10:02:18.000Z",
      "errorMessage": "Out of memory",
      "blockedByKey": null,
      "dependsOn": ["align"]
    },
    {
      "id": "e07b…",
      "key": "report",
      "name": "Report",
      "status": "skipped",
      "attempt": 0,
      "startedAt": null,
      "finishedAt": null,
      "errorMessage": null,
      "blockedByKey": "count-genes",
      "dependsOn": ["count-genes", "align-stats"]
    }
  ]
}
```

The example shows two of the six tasks. The UI calculates durations from the start and finish times.

`GET /executions/:id/events` returns the timeline, oldest first:

```json
[
  {
    "id": "101",
    "type": "task.failed",
    "taskKey": "count-genes",
    "attempt": 1,
    "message": "Count genes failed: Out of memory",
    "createdAt": "2027-01-04T10:02:18.000Z"
  }
]
```

`taskKey` and `attempt` are `null` for events about the whole execution. The UI filters by task itself. There is no pagination, because an execution has at most 50 tasks with a few events each.

## 10. Live updates

`GET /stream` is one Server-Sent Events stream for the whole app.

| Message | Data | What the browser does |
|---|---|---|
| `execution.changed` | `{ "executionId", "pipelineId" }` | Refetches that execution, its timeline and its pipeline |
| `ping` | `{}` | Nothing. Sent every 15 seconds; if none arrives for 40 seconds, the browser reconnects |

Each time the browser connects, it refetches everything on screen, because changes may have been missed. The stream ends, and new connections get `503`, while the API has no database connection to learn about changes from.

These messages carry no state, so one that is late or repeated cannot show wrong data.

## 11. Errors

Every error has the same shape:

```json
{
  "error": {
    "code": "PIPELINE_HAS_CYCLE",
    "message": "Tasks form a cycle: align, count-genes, align",
    "details": { "cycle": ["align", "count-genes", "align"] }
  }
}
```

| Status | Code | When |
|---|---|---|
| 400 | `VALIDATION_FAILED` | A field breaks a rule; `details` lists each field |
| 400 | `UNKNOWN_DEPENDENCY` | `dependsOn` names a task that doesn't exist |
| 400 | `PIPELINE_HAS_CYCLE` | Dependencies form a cycle |
| 400 | `BAD_REQUEST` | The request can't be read, for example malformed JSON |
| 404 | `NOT_FOUND` | No pipeline or execution has that id |
| 409 | `PIPELINE_NAME_TAKEN` | The name is already used |
| 503 | `SERVICE_UNAVAILABLE` | The database can't be reached or doesn't answer in time |
| 500 | `INTERNAL_ERROR` | Anything unexpected; internal details are logged, not returned |

A failed **task** is not an API error. The request succeeds with `200`, and the failure appears in the task's `status` and `errorMessage`.
