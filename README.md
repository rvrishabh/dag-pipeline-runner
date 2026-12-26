# Pipeline Runner

> Outline only. Each section is filled in as that part is built and tested.

## 1. What it is
Two lines and a screenshot of a running execution.

## 2. Run it
- Prerequisite: Docker
- The single command: `docker compose up`
- The URL to open

## 3. One-minute demo
1. Run the pipeline that succeeds and watch tasks run in parallel.
2. Run the one that fails and see which tasks are skipped, and why.
3. Kill a worker during a run and watch another worker retry its task.

## 4. How it works
Architecture diagram, task states, and links to the documents in `docs/`.

## 5. Decisions and tradeoffs
- Postgres as the queue, instead of BullMQ and Redis
- Separate workers, instead of running tasks inside the API
- SSE, instead of WebSockets or polling
- Simulated tasks behind an interface
- Copying the pipeline into each execution
- An event history alongside current state, instead of event sourcing

## 6. Failure and recovery
What happens when a task fails, a worker dies or the browser disconnects.

## 7. Tests
How to run them and what they prove.

## 8. Limits and next steps
Known limits, what was left out and why, and how the system would scale.
