import type { TaskConfig } from '../../pipelines/task-config';

export interface TaskContext {
  config: TaskConfig;
  /** Aborts when the worker no longer owns the task. The runner must then stop. */
  signal: AbortSignal;
  log: (message: string) => Promise<void>;
}

export const TASK_RUNNER = Symbol('TASK_RUNNER');

/** Resolves when the task succeeds and throws when it fails. */
export interface TaskRunner {
  run(context: TaskContext): Promise<void>;
}
