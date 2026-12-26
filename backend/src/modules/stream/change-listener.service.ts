import { setTimeout as sleep } from 'node:timers/promises';
import { Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Client } from 'pg';
import { Subject } from 'rxjs';
import type { Env } from '../../config/env.validation';
import { CHANGE_CHANNEL } from '../events/event-types';

export type StreamMessage =
  | { type: 'execution.changed'; data: { executionId: string; pipelineId: string } }
  | { type: 'resync'; data: Record<string, never> };

const RECONNECT_MS = 1_000;
const CHECK_MS = 10_000;
const TIMEOUT_MS = 5_000;

/** Holds the one Postgres LISTEN connection that feeds every browser. */
@Injectable()
export class ChangeListenerService implements OnApplicationBootstrap, OnApplicationShutdown {
  readonly messages = new Subject<StreamMessage>();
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
    this.messages.complete();
  }

  private async keepListening() {
    const { signal } = this.shutdown;
    let hasConnectedBefore = false;
    while (!signal.aborted) {
      const client = new Client({
        connectionString: this.config.get('DATABASE_URL', { infer: true }),
        connectionTimeoutMillis: TIMEOUT_MS,
        query_timeout: TIMEOUT_MS,
      });
      try {
        await this.listen(client, () => {
          // Changes may have been missed while disconnected.
          if (hasConnectedBefore) this.messages.next({ type: 'resync', data: {} });
          hasConnectedBefore = true;
        });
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
  private async listen(client: Client, onReady: () => void) {
    const { signal } = this.shutdown;
    const broken = new Promise<never>((_, reject) => {
      client.on('error', reject);
      client.on('end', () => reject(new Error('Connection ended')));
      signal.addEventListener('abort', () => reject(new Error('Shutting down')), { once: true });
    });
    broken.catch(() => undefined);

    client.on('notification', ({ channel, payload }) => {
      if (channel !== CHANGE_CHANNEL || !payload) return;
      const data = JSON.parse(payload) as { executionId: string; pipelineId: string };
      this.messages.next({ type: 'execution.changed', data });
    });
    await Promise.race([client.connect(), broken]);
    await Promise.race([client.query(`LISTEN ${CHANGE_CHANNEL}`), broken]);
    onReady();

    // A dropped network gives no error by itself, so check the connection.
    for (;;) {
      await Promise.race([sleep(CHECK_MS, undefined, { signal }), broken]);
      await Promise.race([client.query('SELECT 1'), broken]);
    }
  }
}
