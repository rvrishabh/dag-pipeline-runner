import { setTimeout as sleep } from 'node:timers/promises';
import { Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Client } from 'pg';
import { Observable, Subject } from 'rxjs';
import { AppException } from '../../common/errors/app.exception';
import type { Env } from '../../config/env.validation';
import { CHANGE_CHANNEL } from '../events/event-types';

export interface ExecutionChange {
  executionId: string;
  pipelineId: string;
}

const RECONNECT_MS = 1_000;
const CHECK_MS = 10_000;
const TIMEOUT_MS = 5_000;

/** Holds the one Postgres LISTEN connection that feeds every browser. */
@Injectable()
export class ChangeListenerService implements OnApplicationBootstrap, OnApplicationShutdown {
  /** Exists only while connected, because changes are missed at any other time. */
  private changes: Subject<ExecutionChange> | null = null;
  private readonly logger = new Logger(ChangeListenerService.name);
  private readonly shutdown = new AbortController();
  private loop: Promise<void> = Promise.resolve();

  constructor(private readonly config: ConfigService<Env, true>) {}

  onApplicationBootstrap() {
    this.loop = this.keepListening();
  }

  async onApplicationShutdown() {
    this.shutdown.abort();
    await this.loop;
  }

  /** Ends when the database connection is lost, so that browsers know and reconnect. */
  watch(): Observable<ExecutionChange> {
    if (!this.changes) throw AppException.databaseUnavailable();
    return this.changes;
  }

  private async keepListening() {
    const { signal } = this.shutdown;
    while (!signal.aborted) {
      const client = new Client({
        connectionString: this.config.get('DATABASE_URL', { infer: true }),
        connectionTimeoutMillis: TIMEOUT_MS,
        query_timeout: TIMEOUT_MS,
      });
      try {
        await this.listen(client);
      } catch (error) {
        if (signal.aborted) break;
        const reason = error instanceof Error ? error.message : String(error);
        this.logger.warn(`Live updates lost their database connection: ${reason}`);
        await sleep(RECONNECT_MS, undefined, { signal }).catch(() => undefined);
      } finally {
        void client.end().catch(() => undefined);
      }
    }
  }

  /** Runs until the connection breaks, then throws. */
  private async listen(client: Client) {
    const { signal } = this.shutdown;
    let check: NodeJS.Timeout | undefined;
    let onAbort = () => {};
    const broken = new Promise<never>((_, reject) => {
      onAbort = () => reject(new Error('Shutting down'));
      signal.addEventListener('abort', onAbort, { once: true });
      client.on('error', reject);
      client.on('end', () => reject(new Error('Connection ended')));
      client.on('notification', ({ channel, payload }) => {
        if (channel !== CHANGE_CHANNEL || !payload) return;
        this.changes?.next(JSON.parse(payload) as ExecutionChange);
      });
      const start = async () => {
        await client.connect();
        await client.query(`LISTEN ${CHANGE_CHANNEL}`);
        if (signal.aborted) return;
        this.changes = new Subject();
        // A dropped network gives no error by itself, so check the connection.
        check = setInterval(() => void client.query('SELECT 1').catch(reject), CHECK_MS);
      };
      start().catch(reject);
    });
    try {
      await broken;
    } finally {
      clearInterval(check);
      this.changes?.complete();
      this.changes = null;
      signal.removeEventListener('abort', onAbort);
    }
  }
}
