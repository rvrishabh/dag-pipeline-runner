import { setTimeout as sleep } from 'node:timers/promises';
import { Injectable } from '@nestjs/common';
import type { TaskContext, TaskRunner } from './task-runner.interface';

/** Waits for the configured time, then succeeds or fails as configured. */
@Injectable()
export class SimulatedTaskRunner implements TaskRunner {
  async run({ config, signal, log }: TaskContext) {
    await log(`Simulating ${config.durationMs / 1000}s of work`);
    await sleep(config.durationMs, undefined, { signal });
    if (config.outcome === 'fail') throw new Error(config.errorMessage);
  }
}
