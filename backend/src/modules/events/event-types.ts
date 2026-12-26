export const EventType = {
  ExecutionQueued: 'execution.queued',
  ExecutionStarted: 'execution.started',
  ExecutionSucceeded: 'execution.succeeded',
  ExecutionFailed: 'execution.failed',
  TaskReady: 'task.ready',
  TaskStarted: 'task.started',
  TaskSucceeded: 'task.succeeded',
  TaskFailed: 'task.failed',
  TaskSkipped: 'task.skipped',
  TaskRequeued: 'task.requeued',
  TaskLog: 'task.log',
} as const;

export type EventType = (typeof EventType)[keyof typeof EventType];

/** Postgres channel that carries a message whenever an execution changes. */
export const CHANGE_CHANNEL = 'execution_changed';
