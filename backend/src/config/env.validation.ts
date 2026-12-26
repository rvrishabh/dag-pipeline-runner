export interface Env {
  DATABASE_URL: string;
  PORT: number;
  WORKER_CONCURRENCY: number;
}

/** Runs at startup, so a bad setting stops the process with a clear message. */
export function validateEnv(raw: Record<string, unknown>): Env {
  const databaseUrl = raw.DATABASE_URL;
  if (typeof databaseUrl !== 'string' || !/^postgres(ql)?:\/\//.test(databaseUrl)) {
    throw new Error('DATABASE_URL must be a postgresql:// connection string');
  }
  return {
    DATABASE_URL: databaseUrl,
    PORT: integer(raw.PORT, 'PORT', 3000, 1, 65535),
    WORKER_CONCURRENCY: integer(raw.WORKER_CONCURRENCY, 'WORKER_CONCURRENCY', 4, 1, 50),
  };
}

function integer(value: unknown, name: string, fallback: number, min: number, max: number) {
  if (value === undefined || value === '') return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    throw new Error(`${name} must be a whole number from ${min} to ${max}`);
  }
  return parsed;
}
