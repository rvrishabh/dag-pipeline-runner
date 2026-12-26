# Pipeline Runner: backend file structure

Related: [System design](SYSTEM_DESIGN.md) · [API and database design](API_AND_DB_DESIGN.md)

## 1. Structure

```
backend/
  prisma/
    schema.prisma
    migrations/
  src/
    main.ts                             starts the API
    app.module.ts                       modules the API uses
    app.setup.ts                        validation and error filter; shared with API tests
    worker.ts                           starts the worker
    worker.module.ts                    modules the worker uses
    seed.ts                             creates the example pipelines
    examples.ts                         the example pipelines

    config/
      config.module.ts
      env.validation.ts                 stops startup if a setting is missing or invalid
    prisma/
      prisma.module.ts
      prisma.service.ts
      connection.ts                     time limits, and spotting an unreachable database
    common/
      errors/
        app.exception.ts
        error-codes.ts
      filters/
        http-exception.filter.ts        gives every error the same shape
      validation/                       shared input rules

    modules/
      pipelines/                        define and list pipelines
        pipelines.module.ts
        pipelines.controller.ts
        pipelines.service.ts
        task-config.ts                  how a simulated task behaves
        dto/
          create-pipeline.dto.ts
          pipeline.response.dto.ts
          index.ts
        repositories/
          pipelines.repository.ts
        graph/
          pipeline-graph.ts             cycle and dependency checks, no database
          pipeline-graph.spec.ts

      executions/                       queue and inspect executions
        executions.module.ts
        executions.controller.ts
        executions.service.ts
        dto/
          execution.response.dto.ts
          event.response.dto.ts
          index.ts
        repositories/
          executions.repository.ts

      engine/                           runs tasks; loaded only by the worker
        engine.module.ts
        engine.constants.ts             lease, heartbeat, polling and attempt limits
        services/
          worker-loop.service.ts        claims tasks and fills free slots
          task-lease.ts                 renews a task's lease, or stops the task
          recovery.service.ts           retries tasks whose worker died
        repositories/
          engine.repository.ts          claim, heartbeat, finish, recover (raw SQL)
        queue/
          task-source.interface.ts      where the next task comes from
          postgres-task-source.ts
        runners/
          task-runner.interface.ts      what a task does
          simulated-task.runner.ts

      events/                           execution history
        events.module.ts
        event-types.ts
        repositories/
          events.repository.ts          adds and reads events

      stream/                           live updates
        stream.module.ts
        stream.controller.ts            GET /stream (SSE)
        change-listener.service.ts      Postgres LISTEN connection

      health/
        health.module.ts
        health.controller.ts

  test/
    helpers/                            test database, engine, API and network
    engine/                             engine tests on a real Postgres
    api/                                HTTP tests
  scripts/
    local-stack.ts                      runs everything without Docker
  Dockerfile                            one image for the API, workers and setup
```

## 2. What each layer does

```
request ──> controller ──> service ──> repository ──> Postgres
```

| Layer | Does | Must not |
|---|---|---|
| Controller | Routes, reads input, returns the response | Contain business rules or use Prisma |
| DTO | Validates input, describes output for Swagger | Contain logic |
| Service | Business rules | Contain SQL or HTTP details |
| Repository | All database access | Decide business rules, except as below |

**The exception is `engine.repository.ts`.** Finishing a task and releasing the next ones must be one database transaction, so those steps stay together there instead of being spread across services.

## 3. Rules

1. **One folder per feature.** Everything about pipelines is in `modules/pipelines`.
2. **Create folders only when needed.** One service sits next to its module; a `services/` folder appears when there are two or more.
3. **The API never imports `engine/`.** It queues work by saving rows, which keeps the two processes independent.
4. **Events are saved in the caller's transaction.** `events.repository.ts` takes the open transaction as an argument.
5. **`common/` holds only shared technical code.** Code for one feature stays in that feature.
6. **Types live beside the code that uses them.** Prisma generates the database types.
7. **Pure logic has no database access**, so it can be tested directly.
8. **Unit tests sit beside their file** as `*.spec.ts`. Tests that need a database or HTTP go in `test/`.

## 4. Names

| Kind | Example |
|---|---|
| Files | `create-pipeline.dto.ts` |
| Feature folders | plural: `pipelines`, `executions` |
| Classes | `PipelinesService`, `EngineRepository` |
| Endpoints | plural nouns: `/pipelines/:id/executions` |
| Database | `snake_case` tables and columns, mapped to `camelCase` in Prisma |

## 5. Adding an endpoint

1. Add the input or response DTO.
2. Add the repository method.
3. Add the rule to the service, with a test.
4. Add the controller route.
5. Update the [API document](API_AND_DB_DESIGN.md).
