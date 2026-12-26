import { randomUUID } from 'node:crypto';
import { hostname } from 'node:os';
import { setTimeout as sleep } from 'node:timers/promises';
import {
  BeforeApplicationShutdown,
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../../config/env.validation';
import { ENGINE_OPTIONS, type EngineOptions } from '../engine.constants';
import { TASK_SOURCE, type ClaimedTask, type TaskSource } from '../queue/task-source.interface';
import { EngineRepository, type TaskResult } from '../repositories/engine.repository';
import { TASK_RUNNER, type TaskRunner } from '../runners/task-runner.interface';
import { RecoveryService } from './recovery.service';
import { TaskLease } from './task-lease';

/** Claims tasks while it has free slots, and runs each one to a saved result. */
@Injectable()
export class WorkerLoopService implements OnApplicationBootstrap, BeforeApplicationShutdown {
  readonly workerId = `${hostname()}-${randomUUID().slice(0, 8)}`;
  private readonly logger = new Logger(WorkerLoopService.name);
  private readonly running = new Set<Promise<void>>();
  private readonly shutdown = new AbortController();
  private readonly concurrency: number;
  private loop: Promise<void> = Promise.resolve();

  constructor(
    private readonly engine: EngineRepository,
    private readonly recovery: RecoveryService,
    @Inject(TASK_SOURCE) private readonly source: TaskSource,
    @Inject(TASK_RUNNER) private readonly runner: TaskRunner,
    @Inject(ENGINE_OPTIONS) private readonly options: EngineOptions,
    config: ConfigService<Env, true>,
  ) {
    this.concurrency = config.get('WORKER_CONCURRENCY', { infer: true });
  }

  onApplicationBootstrap() {
    this.logger.log(`Worker ${this.workerId} started with ${this.concurrency} slots`);
    this.loop = this.claimTasks();
  }

  async beforeApplicationShutdown() {
    this.shutdown.abort();
    await this.loop;
    await Promise.all(this.running);
  }

  private async claimTasks() {
    const { signal } = this.shutdown;
    while (!signal.aborted) {
      if (this.running.size >= this.concurrency) {
        await Promise.race(this.running);
        continue;
      }
      try {
        // Measured before the claim, so our view of the lease ends first.
        const claimedAt = performance.now();
        const task = await this.source.claimNext(this.workerId);
        if (task) this.start(task, claimedAt);
        else await this.idle();
      } catch (error) {
        this.logger.error(`Could not claim a task: ${describe(error)}`);
        await this.pause(this.options.errorBackoffMs);
      }
    }
  }

  private start(task: ClaimedTask, claimedAt: number) {
    const run = this.execute(task, claimedAt)
      .catch((error) => this.logger.error(`${task.name} (${task.id}): ${describe(error)}`))
      .finally(() => this.running.delete(run));
    this.running.add(run);
  }

  private async execute(task: ClaimedTask, claimedAt: number) {
    const lease = new TaskLease(claimedAt, this.options, () => this.engine.renewLease(task));
    const signal = AbortSignal.any([lease.signal, this.shutdown.signal]);
    try {
      const result = await this.runTask(task, signal);
      // From here the lease only counts down. If the result can't be saved in
      // time, recovery takes over instead of the task staying "running" forever.
      lease.stopRenewing();
      if (result) await this.save(task, result, lease.signal);
      else if (this.shutdown.signal.aborted) await this.release(task);
      else this.logger.warn(`Lost ${task.name} (${task.id}); discarding its result`);
    } finally {
      lease.dispose();
    }
  }

  /** Returns null when the task was interrupted and so has no result. */
  private async runTask(task: ClaimedTask, signal: AbortSignal): Promise<TaskResult | null> {
    const interrupted = new Promise<null>((resolve) => {
      if (signal.aborted) resolve(null);
      signal.addEventListener('abort', () => resolve(null), { once: true });
    });
    const log = (message: string) => this.log(task, message);
    const finished = (async (): Promise<TaskResult | null> => {
      try {
        await this.runner.run({ config: task.config, signal, log });
        return { status: 'succeeded' };
      } catch (error) {
        return signal.aborted ? null : { status: 'failed', errorMessage: toErrorMessage(error) };
      }
    })();
    // The race frees the slot even if a runner ignores the abort signal.
    return Promise.race([finished, interrupted]);
  }

  /** A log line that can't be saved must not turn a good task into a failed one. */
  private async log(task: ClaimedTask, message: string) {
    try {
      await this.engine.log(task, storable(message));
    } catch (error) {
      this.logger.warn(`Could not save a log line of ${task.name}: ${describe(error)}`);
    }
  }

  private async save(task: ClaimedTask, result: TaskResult, leaseSignal: AbortSignal) {
    while (!leaseSignal.aborted) {
      try {
        const saved = await this.engine.finish(task, result);
        if (!saved) this.logger.warn(`${task.name} (${task.id}) was already taken over`);
        return;
      } catch (error) {
        this.logger.error(`Could not save ${task.name} (${task.id}): ${describe(error)}`);
        await sleep(this.options.errorBackoffMs, undefined, { signal: leaseSignal }).catch(
          () => undefined,
        );
      }
    }
  }

  private async release(task: ClaimedTask) {
    await this.engine.expireLease(task);
    await this.recovery.recoverTask(task);
  }

  /** Waits for the next poll, or until a finished task may have released others. */
  private async idle() {
    await Promise.race([this.pause(this.options.idlePollMs), ...this.running]);
  }

  private async pause(ms: number) {
    await sleep(ms, undefined, { signal: this.shutdown.signal }).catch(() => undefined);
  }
}

function describe(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

function toErrorMessage(error: unknown) {
  return storable(describe(error)) || 'The task failed without a message';
}

/** Runner output is untrusted: remove what Postgres can't store and limit length. */
function storable(text: string) {
  return text.replaceAll('\0', '').slice(0, 2_000).toWellFormed();
}
