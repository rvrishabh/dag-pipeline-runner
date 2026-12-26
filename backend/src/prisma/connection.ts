import { Socket } from 'node:net';
import type { PoolConfig } from 'pg';
import { Prisma } from '../generated/prisma/client';

/** Shorter than the browser's 10 seconds, so users get our answer and not theirs. */
const SILENCE_MS = 8_000;

/** Limits every wait, so a database that goes silent can't hang the app. */
export function connectionOptions(connectionString: string): PoolConfig {
  return {
    connectionString,
    connectionTimeoutMillis: 5_000,
    // Unused connections close before they look silent.
    idleTimeoutMillis: 5_000,
    stream: createSocket,
    options: [
      // The Prisma adapter drops time zone offsets, so times are only right in UTC.
      '-c timezone=UTC',
      // If we vanish during a transaction, Postgres must not keep our locks.
      '-c idle_in_transaction_session_timeout=5000',
      '-c statement_timeout=8000',
    ].join(' '),
  };
}

/**
 * Closes the connection when the database stops answering. The driver's own
 * `query_timeout` keeps it open and may reuse it halfway through a transaction.
 */
function createSocket() {
  const socket = new Socket();
  socket.setTimeout(SILENCE_MS, () => {
    const error = new Error('The database stopped answering');
    socket.destroy(Object.assign(error, { code: 'ETIMEDOUT', errno: -1, syscall: 'read' }));
  });
  return socket;
}

/** Prisma could not get a connection from the pool, or could not open a transaction. */
const NO_CONNECTION_CODES = ['P2024', 'P2028'];
const CONNECTION_PROBLEMS = ['DatabaseNotReachable', 'ConnectionClosed', 'SocketTimeout'];

/** True when a query failed because of the connection, not because of the query. */
export function isDatabaseUnavailable(error: unknown) {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    const { cause } = (error.meta?.driverAdapterError ?? {}) as { cause?: DriverProblem };
    return (
      NO_CONNECTION_CODES.includes(error.code) ||
      CONNECTION_PROBLEMS.includes(cause?.kind ?? '') ||
      // Postgres class 57: starting up, shutting down, or it stopped a slow query.
      Boolean(cause?.originalCode?.startsWith('57'))
    );
  }
  // The driver gives these no code.
  return error instanceof Error && /^(Connection terminated|timeout expired)/.test(error.message);
}

interface DriverProblem {
  kind: string;
  originalCode?: string;
}
