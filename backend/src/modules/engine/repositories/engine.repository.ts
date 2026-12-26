import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client';
import { PrismaService, type Tx } from '../../../prisma/prisma.service';
import { EventType } from '../../events/event-types';
import { EventsRepository, type NewEvent } from '../../events/repositories/events.repository';
import { ENGINE_OPTIONS, type EngineOptions } from '../engine.constants';
import type { ClaimedTask } from '../queue/task-source.interface';

export type TaskResult = { status: 'succeeded' } | { status: 'failed'; errorMessage: string };

interface TaskRef {
  id: string;
  key: string;
  name: string;
  attempt: number;
}

/**
 * Every state change of a running execution. Rules that keep it correct:
 *
 * - Finishing and recovery lock the execution row first, so two tasks of one
 *   execution can't finish at the same moment and each miss the other's result.
 * - That relies on READ COMMITTED: after waiting for the lock, the next
 *   statement sees what the previous holder committed.
 * - Claiming locks a `ready` task first. Nothing else ever locks a `ready` task,
 *   so the two lock orders can't deadlock.
 * - Times come from `clock_timestamp()`, the database clock at that moment.
 *   `now()` is the start of the transaction, which may be before a lock wait.
 */
@Injectable()
export class EngineRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventsRepository,
    @Inject(ENGINE_OPTIONS) private readonly options: EngineOptions,
  ) {}

  /** Takes the task that has been ready longest. `SKIP LOCKED` avoids double claims. */
  claimNext(workerId: string): Promise<ClaimedTask | null> {
    return this.transaction(async (tx) => {
      const [task] = await tx.$queryRaw<ClaimedTask[]>`
        UPDATE task_runs
        SET status = 'running',
            attempt = attempt + 1,
            worker_id = ${workerId},
            started_at = clock_timestamp(),
            lease_expires_at = ${this.leaseEnd()}
        WHERE id = (
          SELECT id FROM task_runs
          WHERE status = 'ready'
          ORDER BY ready_at, id
          FOR UPDATE SKIP LOCKED
          LIMIT 1
        )
        RETURNING id, execution_id AS "executionId", key, name, config, attempt,
                  worker_id AS "workerId"`;
      if (!task) return null;

      const isFirstTask = await tx.$executeRaw`
        UPDATE executions SET status = 'running', started_at = clock_timestamp()
        WHERE id = ${task.executionId}::uuid AND status = 'queued'`;

      const retry = task.attempt > 1 ? ` (attempt ${task.attempt})` : '';
      await this.events.append(tx, task.executionId, [
        ...(isFirstTask
          ? [{ type: EventType.ExecutionStarted, message: 'Execution started' }]
          : []),
        taskEvent(EventType.TaskStarted, task, `${task.name} started${retry}`),
      ]);
      return task;
    });
  }

  /** Keeps ownership of a running task. False means another worker may have it. */
  async renewLease({ id, attempt, workerId }: ClaimedTask): Promise<boolean> {
    const updated = await this.prisma.$executeRaw`
      UPDATE task_runs SET lease_expires_at = ${this.leaseEnd()}
      WHERE id = ${id}::uuid AND status = 'running'
        AND attempt = ${attempt} AND worker_id = ${workerId}`;
    return updated === 1;
  }

  /** Adds a line to the timeline, unless this run no longer owns the task. */
  async log({ id, executionId, attempt, workerId }: ClaimedTask, message: string) {
    await this.transaction(async (tx) => {
      const owned = await tx.$queryRaw<unknown[]>`
        SELECT 1 FROM task_runs
        WHERE id = ${id}::uuid AND status = 'running'
          AND attempt = ${attempt} AND worker_id = ${workerId}
        FOR SHARE`;
      if (owned.length === 0) return;
      await this.events.append(tx, executionId, [
        { type: EventType.TaskLog, message, taskRunId: id, attempt },
      ]);
    });
  }

  /**
   * Saves a result and everything that follows from it: releasing or skipping
   * later tasks and closing the execution. Returns false, changing nothing, when
   * the task was already taken from this worker.
   */
  finish(task: ClaimedTask, result: TaskResult): Promise<boolean> {
    return this.transaction(async (tx) => {
      await this.lockExecution(tx, task.executionId);
      const errorMessage = result.status === 'failed' ? result.errorMessage : null;
      const updated = await tx.$executeRaw`
        UPDATE task_runs
        SET status = ${result.status}::task_run_status, finished_at = clock_timestamp(),
            error_message = ${errorMessage}, worker_id = NULL, lease_expires_at = NULL
        WHERE id = ${task.id}::uuid AND status = 'running'
          AND attempt = ${task.attempt} AND worker_id = ${task.workerId}`;
      if (updated === 0) return false;

      const events =
        result.status === 'succeeded'
          ? await this.afterSuccess(tx, task)
          : await this.afterFailure(tx, task, result.errorMessage);
      events.push(...(await this.closeIfDone(tx, task.executionId)));
      await this.events.append(tx, task.executionId, events);
      return true;
    });
  }

  findExpired() {
    return this.prisma.$queryRaw<{ id: string; executionId: string }[]>`
      SELECT id, execution_id AS "executionId" FROM task_runs
      WHERE status = 'running' AND lease_expires_at <= clock_timestamp()
      ORDER BY lease_expires_at
      LIMIT 100`;
  }

  /** Gives up a running task during shutdown, so recovery can take it at once. */
  async expireLease({ id, attempt, workerId }: ClaimedTask) {
    await this.prisma.$executeRaw`
      UPDATE task_runs SET lease_expires_at = clock_timestamp()
      WHERE id = ${id}::uuid AND status = 'running'
        AND attempt = ${attempt} AND worker_id = ${workerId}`;
  }

  /** Retries an abandoned task, or fails it once its attempts are used up. */
  recover({ id, executionId }: { id: string; executionId: string }) {
    const { maxAttempts } = this.options;
    return this.transaction(async (tx): Promise<'requeued' | 'failed' | null> => {
      await this.lockExecution(tx, executionId);
      // Checks the lease again: its owner may have renewed it in the meantime.
      const errorMessage = `Worker stopped responding (${maxAttempts} attempts)`;
      const [task] = await tx.$queryRaw<(TaskRef & { status: 'ready' | 'failed' })[]>`
        UPDATE task_runs
        SET worker_id = NULL, lease_expires_at = NULL,
            status = CASE WHEN attempt < ${maxAttempts} THEN 'ready' ELSE 'failed' END::task_run_status,
            ready_at = CASE WHEN attempt < ${maxAttempts} THEN clock_timestamp() ELSE ready_at END,
            started_at = CASE WHEN attempt < ${maxAttempts} THEN NULL ELSE started_at END,
            finished_at = CASE WHEN attempt < ${maxAttempts} THEN NULL ELSE clock_timestamp() END,
            error_message = CASE WHEN attempt < ${maxAttempts} THEN NULL ELSE ${errorMessage} END
        WHERE id = ${id}::uuid AND status = 'running' AND lease_expires_at <= clock_timestamp()
        RETURNING id, key, name, attempt, status::text`;
      if (!task) return null;

      if (task.status === 'ready') {
        const message = `${task.name} will run again: its worker stopped responding (attempt ${task.attempt} of ${maxAttempts})`;
        await this.events.append(tx, executionId, [
          taskEvent(EventType.TaskRequeued, task, message),
        ]);
        return 'requeued';
      }
      const events = await this.afterFailure(tx, task, errorMessage);
      events.push(...(await this.closeIfDone(tx, executionId)));
      await this.events.append(tx, executionId, events);
      return 'failed';
    });
  }

  /** Releases each waiting task whose dependencies have now all succeeded. */
  private async afterSuccess(tx: Tx, task: TaskRef): Promise<NewEvent[]> {
    const released = await tx.$queryRaw<TaskRef[]>`
      UPDATE task_runs AS child SET status = 'ready', ready_at = clock_timestamp()
      WHERE child.status = 'pending'
        AND child.id IN (
          SELECT task_run_id FROM task_run_dependencies
          WHERE depends_on_task_run_id = ${task.id}::uuid
        )
        AND NOT EXISTS (
          SELECT 1 FROM task_run_dependencies AS link
          JOIN task_runs AS parent ON parent.id = link.depends_on_task_run_id
          WHERE link.task_run_id = child.id AND parent.status <> 'succeeded'
        )
      RETURNING id, key, name, attempt, position`;
    return [
      taskEvent(EventType.TaskSucceeded, task, `${task.name} succeeded`),
      ...inOrder(released).map((child) =>
        taskEvent(EventType.TaskReady, child, `${child.name} is ready`),
      ),
    ];
  }

  /** Skips everything downstream. Other branches carry on. */
  private async afterFailure(tx: Tx, task: TaskRef, error: string): Promise<NewEvent[]> {
    const skipped = await tx.$queryRaw<TaskRef[]>`
      WITH RECURSIVE downstream AS (
        SELECT task_run_id FROM task_run_dependencies
        WHERE depends_on_task_run_id = ${task.id}::uuid
        UNION
        SELECT link.task_run_id FROM task_run_dependencies AS link
        JOIN downstream ON link.depends_on_task_run_id = downstream.task_run_id
      )
      UPDATE task_runs SET status = 'skipped', blocked_by_key = ${task.key}
      WHERE status = 'pending' AND id IN (SELECT task_run_id FROM downstream)
      RETURNING id, key, name, attempt, position`;
    return [
      taskEvent(EventType.TaskFailed, task, `${task.name} failed: ${error}`),
      ...inOrder(skipped).map((child) =>
        taskEvent(EventType.TaskSkipped, child, `${child.name} skipped: ${task.name} failed`),
      ),
    ];
  }

  private async closeIfDone(tx: Tx, executionId: string): Promise<NewEvent[]> {
    const [closed] = await tx.$queryRaw<{ status: 'succeeded' | 'failed' }[]>`
      UPDATE executions
      SET finished_at = clock_timestamp(),
          status = CASE WHEN EXISTS (
            SELECT 1 FROM task_runs
            WHERE execution_id = ${executionId}::uuid AND status <> 'succeeded'
          ) THEN 'failed' ELSE 'succeeded' END::execution_status
      WHERE id = ${executionId}::uuid AND NOT EXISTS (
        SELECT 1 FROM task_runs
        WHERE execution_id = ${executionId}::uuid AND status IN ('pending', 'ready', 'running')
      )
      RETURNING status::text`;
    if (!closed) return [];
    return [
      closed.status === 'succeeded'
        ? { type: EventType.ExecutionSucceeded, message: 'Execution succeeded' }
        : { type: EventType.ExecutionFailed, message: 'Execution failed' },
    ];
  }

  /** `NO KEY` still excludes other finishes, but lets claims insert their events. */
  private lockExecution(tx: Tx, executionId: string) {
    return tx.$queryRaw`
      SELECT 1 FROM executions WHERE id = ${executionId}::uuid FOR NO KEY UPDATE`;
  }

  private leaseEnd() {
    return Prisma.sql`clock_timestamp() + ${this.options.leaseMs}::int * interval '1 millisecond'`;
  }

  private transaction<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(work, {
      isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
    });
  }
}

function taskEvent(type: EventType, task: TaskRef, message: string): NewEvent {
  return { type, message, taskRunId: task.id, attempt: task.attempt };
}

function inOrder(tasks: (TaskRef & { position?: number })[]) {
  return tasks.sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
}
