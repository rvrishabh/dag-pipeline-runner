export const TASK_OUTCOMES = ['succeed', 'fail'] as const;

/** How a simulated task behaves. Stored as JSON with the task. */
export interface TaskConfig {
  durationMs: number;
  outcome: (typeof TASK_OUTCOMES)[number];
  errorMessage?: string;
}
