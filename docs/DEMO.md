# Demo guide

The app comes with one example pipeline for each situation. Three of them run once at the first start. Click **Run** on any other one to watch it live.

Run one at a time. All pipelines share 8 slots (two workers with four each), so running several together makes tasks wait for each other.

## Examples

| Pipeline | What it shows | What to look for | Takes |
|---|---|---|---|
| **Steps in order** | Tasks that depend on each other | One bar starts where the previous one ends | 7 s |
| **Independent tasks** | Tasks that depend on nothing | All four start at the same moment | 6 s |
| **Variant calling (4 samples)** | Parallel work that joins, then splits again | "Merge variants" waits for all four samples | 18 s |
| **RNA-Seq analysis** | A realistic mix of both | "Count genes" and "Align stats" run together | 24 s |
| **Fast and slow branches** | A quick branch never waits for a slow one | Three quick tasks finish during "Full alignment" | 16 s |
| **Complex graph** | Many shared dependencies | Each task starts as soon as its own dependencies are done | 18 s |
| **RNA-Seq (bad sample)** | One task fails | Its error is shown, "Report" is skipped, "Align stats" still finishes | 20 s |
| **First task fails** | Nothing can continue | Everything after it is skipped, and says why | 3 s |
| **Two of four samples fail** | Several failures at once | Good samples finish their reports; the merged report is skipped | 8 s |
| **Separate groups** | Two unrelated groups in one pipeline | Mouse fails, human still succeeds | 8 s |
| **More tasks than slots** | A full queue | 8 run at once; the others are "Ready" and wait for a free slot | 14 s |
| **Worker crash test** | Recovery from a crash | See below | 1 to 2 min |

## A five-minute demo

1. **Order and parallel work.** Run "Variant calling (4 samples)" and open it. Point at the bars: four samples side by side, then the merge.
2. **Failure.** Run "Two of four samples fail". Click a failed task to see its error, then a skipped one to see what caused it.
3. **A full queue.** Run "More tasks than slots". Never more than 8 tasks are running.
4. **Your own pipeline.** Click **New pipeline** and name the first task. **Add next task** creates one that waits for it. **Add parallel task** creates one that runs beside it. The graph changes while you type.
5. **A crash.** Do the crash test below.

## Crash test

1. Run **Worker crash test** and open it. Its five long tasks need both workers.
2. After a few seconds, kill one worker:

   ```bash
   docker kill pipeline-runner-worker-1
   ```

3. For about 20 seconds its tasks still show "Running", because nobody knows yet that the worker is gone. Then the timeline says "its worker stopped responding (attempt 1 of 3)".
4. The other worker runs those tasks again as soon as it has a free slot, and the execution still ends as "Done".
5. Bring the worker back:

   ```bash
   docker compose up -d
   ```

## Other things to try

| Do this | What happens |
|---|---|
| Open the pipelines list in two windows and click Run in one | The status changes in both |
| Refresh or close the page during a run | Nothing is lost: the work happens on the server |
| Create a pipeline with a name that exists | A message at the name field; the form keeps everything |
| Try to make two tasks wait for each other | The form doesn't allow it |
| `docker compose stop db`, then `docker compose start db` | A yellow bar appears, then the page catches up by itself |

[User flow](USER_FLOW.md) explains what happens behind each click.
