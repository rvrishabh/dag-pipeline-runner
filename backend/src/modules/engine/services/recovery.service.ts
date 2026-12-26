import {
  BeforeApplicationShutdown,
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
} from '@nestjs/common';
import { setTimeout as sleep } from 'node:timers/promises';
import { ENGINE_OPTIONS, type EngineOptions } from '../engine.constants';
import { EngineRepository } from '../repositories/engine.repository';

/** Finds tasks whose worker died. Every worker does this, so none is special. */
@Injectable()
export class RecoveryService implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger(RecoveryService.name);
  private readonly shutdown = new AbortController();
  private loop: Promise<void> = Promise.resolve();

  constructor(
    private readonly engine: EngineRepository,
    @Inject(ENGINE_OPTIONS) private readonly options: EngineOptions,
  ) {}

  onApplicationBootstrap() {
    this.loop = this.sweepRegularly();
  }

  async beforeApplicationShutdown() {
    this.shutdown.abort();
    await this.loop;
  }

  async sweep() {
    for (const task of await this.engine.findExpired()) {
      try {
        await this.recoverTask(task);
      } catch (error) {
        // One bad task must not stop the others from being recovered.
        this.logger.error(`Could not recover task ${task.id}`, error);
      }
    }
  }

  async recoverTask(task: { id: string; executionId: string }) {
    const outcome = await this.engine.recover(task);
    if (outcome) this.logger.warn(`Recovered task ${task.id}: ${outcome}`);
  }

  private async sweepRegularly() {
    const { signal } = this.shutdown;
    while (!signal.aborted) {
      await this.sweep().catch((error) => this.logger.error('Recovery sweep failed', error));
      await sleep(this.options.recoveryMs, undefined, { signal }).catch(() => undefined);
    }
  }
}
