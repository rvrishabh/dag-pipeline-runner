import type { TaskConfig } from '../../pipelines/task-config';

export interface ClaimedTask {
  id: string;
  executionId: string;
  key: string;
  name: string;
  config: TaskConfig;
  /** With `workerId`, identifies this run. Results from any other are rejected. */
  attempt: number;
  workerId: string;
}

export const TASK_SOURCE = Symbol('TASK_SOURCE');

/**
 * Where workers get their next task. A queue such as BullMQ or SQS could replace
 * the Postgres version, as long as it still claims the row before returning it.
 */
export interface TaskSource {
  claimNext(workerId: string): Promise<ClaimedTask | null>;
}
