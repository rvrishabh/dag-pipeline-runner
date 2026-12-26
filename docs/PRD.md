# Pipeline Runner: product requirements (PRD)

Status: approved

Related: [System design](SYSTEM_DESIGN.md) · [API and database design](API_AND_DB_DESIGN.md)

## 1. Problem

Many kinds of work consist of steps that must run in a certain order. Run by hand, that means starting each step, waiting, checking the result and starting the next. This is slow, steps that could run together often don't, and a failure can go unnoticed.

## 2. Product

A web app where a user describes the steps once as a **pipeline**, runs it with one click, and watches its progress live.

| Term | Meaning |
|---|---|
| Pipeline | A saved definition: a name, tasks, and which tasks depend on which |
| Task | One step in a pipeline |
| Execution | One run of a pipeline; a pipeline can have many |
| Task run | One task within one execution |

**User:** one trusted person who defines pipelines, runs them and investigates failures. They should not need the API or a terminal.

## 3. Principle

**The status shown must be true.** This matters more than any extra feature. An honest "failed" is useful; a wrong "succeeded" is harmful.

## 4. User stories and acceptance criteria

### US1. Define a pipeline

> As a user, I can define a pipeline by giving it a name and specifying its tasks, including which tasks depend on which.

- I can add and remove tasks, and choose each task's dependencies from the other tasks.
- I see a graph preview while I edit.
- I cannot save a pipeline with a missing or duplicate name, no tasks, or dependencies that form a cycle. The message says exactly what is wrong.

### US2. Queue an execution

> As a user, I can queue a pipeline for execution so the system runs its tasks in the correct order, respecting dependencies and running independent tasks concurrently where possible.

- Queueing returns immediately; the work happens in the background.
- A task starts only after all its dependencies have succeeded.
- Tasks that don't depend on each other run at the same time when workers are free.
- I can queue the same pipeline again while it is running. Each execution is independent.

### US3. See all pipelines

> As a user, I can see a list of my pipelines and the current status of each one at a glance.

- Each pipeline shows the status and time of its latest execution, or "Never run".

### US4. Trigger from the UI

> As a user, I can trigger a new pipeline execution from the UI without touching the API directly.

- There is a Run button on the pipeline list and on the pipeline page.

### US5. Inspect an execution

> As a user, I can inspect a pipeline execution to see the state of each individual task, when it ran, how long it took, and what went wrong if it failed.

- Each task shows its state, start time and duration.
- A failed task shows its error.
- A skipped task shows which failed task caused it.
- A timeline shows everything that happened in the execution, in order.
- Past executions stay available and never change.

## 5. Constraints

| Constraint from the brief | What we commit to |
|---|---|
| Handle task failures gracefully | Every execution ends in a final state, even if a worker process dies |
| UI stays current without a refresh | Changes appear on their own, normally within a second |
| Run locally from a single command | `docker compose up`, with no accounts, keys or manual setup |

## 6. What happens on failure

| Situation | Behaviour |
|---|---|
| A task fails | Tasks that depend on it, directly or indirectly, are skipped. Independent branches finish. The execution is marked failed. |
| A worker process dies | Its tasks restart automatically on another worker, up to 3 attempts in total. Then they are marked failed. |
| The browser loses its connection | A banner appears, and the page catches up when the connection returns. |

A task that reports an error is not retried automatically, because it would usually fail the same way again.

## 7. Out of scope

| Left out | Reason |
|---|---|
| Login and multiple users | Not in the brief; the app assumes one trusted user |
| Editing and deleting pipelines | Not in the brief; the design leaves room for editing |
| Cancelling, or resuming from a failed task | Not in the brief; run the pipeline again |
| Scheduled runs | Not in the brief |
| Running real commands or containers | Tasks are **simulated**: each has a duration and a chosen outcome. This keeps the project safe to run and makes failures easy to show. |
| Cloud deployment | The brief asks for a local setup |

## 8. Screens

**Pipelines** (home): every pipeline, its latest status, and a Run button.

```
Pipelines                                        [+ New pipeline]
────────────────────────────────────────────────────────────────
RNA-Seq analysis      6 tasks   ● Running    12s ago      [Run]
RNA-Seq (bad sample)  6 tasks   ✕ Failed     2 min ago    [Run]
```

**New pipeline**: a form for the name and tasks. Each task has a name, duration, outcome and a "depends on" picker. A graph preview updates as the user types. Task keys are generated from names.

**Pipeline**: its graph, a Run button and its past executions.

**Execution**: the graph coloured by state, and a task table.

```
RNA-Seq (bad sample) · ✕ Failed · 20s

  Task             State       Started    Duration   Detail
  Quality check    ✓ Done      10:02:01   3.0s
  Trim             ✓ Done      10:02:04   4.0s
  Align            ✓ Done      10:02:08   8.0s
  Count genes      ✕ Failed    10:02:16   2.0s       Out of memory
  Align stats      ✓ Done      10:02:16   5.0s
  Report           – Skipped   –          –          Count genes failed
```

- A timeline below the table lists every event, for example "Align started" or "Report skipped: Count genes failed".
- Selecting a task shows its attempt number and full error, and filters the timeline to that task.
- Running tasks show a ticking duration.
- State is shown with an icon and text as well as colour.
- Every page has loading, empty and error states. A banner appears while live updates are disconnected.

## 9. Definition of done

- Every acceptance criterion above works in the UI.
- `docker compose up` on a clean machine leads to a working app with example pipelines for each situation, including failures.
- Killing a worker mid-run does not leave the execution stuck.
- The README explains how to run the system and the tradeoffs made.
- The git history shows the work in small, meaningful commits.
