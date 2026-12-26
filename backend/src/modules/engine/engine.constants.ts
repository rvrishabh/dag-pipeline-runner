export interface EngineOptions {
  /** How long a worker owns a task before it must renew. */
  leaseMs: number;
  heartbeatMs: number;
  /** How often each worker looks for tasks whose worker died. */
  recoveryMs: number;
  /** How long an idle worker waits before looking for work again. */
  idlePollMs: number;
  /** How long to wait after a database error. */
  errorBackoffMs: number;
  /** Total tries for a task whose worker keeps dying. */
  maxAttempts: number;
}

export const ENGINE_OPTIONS = Symbol('ENGINE_OPTIONS');

export const DEFAULT_ENGINE_OPTIONS: EngineOptions = {
  leaseMs: 15_000,
  heartbeatMs: 5_000,
  recoveryMs: 5_000,
  idlePollMs: 500,
  errorBackoffMs: 1_000,
  maxAttempts: 3,
};
