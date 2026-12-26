import type { QueryClient, QueryKey } from '@tanstack/react-query';
import { API_URL } from './client';
import { eventsQuery, executionQuery, historyQuery, pipelinesQuery } from './queries';

const RETRY_MS = 2_000;
const OPEN_LIMIT_MS = 5_000;
/** The server sends a ping every 15 seconds. */
const SILENCE_LIMIT_MS = 40_000;

/**
 * Keeps cached data current. Messages only say that something changed, so each
 * one refetches the affected data, and every (re)connection refetches all of it.
 */
export function startLiveUpdates(client: QueryClient, onStatus: (isConnected: boolean) => void) {
  const refetch = createRefetcher(client);
  let source: EventSource | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const disconnect = () => {
    clearTimeout(timer);
    source?.close();
    source = undefined;
  };
  const reconnectAfter = (ms: number) => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      onStatus(false);
      connect();
    }, ms);
  };
  const connect = () => {
    disconnect();
    source = new EventSource(`${API_URL}/stream`);
    reconnectAfter(OPEN_LIMIT_MS);
    source.addEventListener('open', () => {
      onStatus(true);
      reconnectAfter(SILENCE_LIMIT_MS);
      refetch('all');
    });
    source.addEventListener('ping', () => reconnectAfter(SILENCE_LIMIT_MS));
    source.addEventListener('resync', () => refetch('all'));
    source.addEventListener('execution.changed', (message) => {
      reconnectAfter(SILENCE_LIMIT_MS);
      const { executionId, pipelineId } = JSON.parse(message.data as string) as {
        executionId: string;
        pipelineId: string;
      };
      refetch([
        executionQuery(executionId).queryKey,
        eventsQuery(executionId).queryKey,
        historyQuery(pipelineId).queryKey,
        pipelinesQuery.queryKey,
      ]);
    });
    source.addEventListener('error', () => {
      onStatus(false);
      // Browsers give up for good after an HTTP error, so always retry ourselves.
      source?.close();
      reconnectAfter(RETRY_MS);
    });
  };

  // Browsers allow about six connections per site. Hidden tabs give theirs up
  // and catch up when they are shown again.
  const onVisibilityChange = () => (document.hidden ? disconnect() : connect());
  document.addEventListener('visibilitychange', onVisibilityChange);
  onVisibilityChange();

  return () => {
    document.removeEventListener('visibilitychange', onVisibilityChange);
    disconnect();
  };
}

/**
 * Refetches one batch at a time. Changes that arrive meanwhile go in the next
 * batch, so a burst can neither flood the server nor be missed.
 */
function createRefetcher(client: QueryClient) {
  const waiting = new Map<string, QueryKey>();
  let isRunning = false;

  const run = async () => {
    if (isRunning) return;
    isRunning = true;
    while (waiting.size > 0) {
      const keys = [...waiting.values()];
      waiting.clear();
      await Promise.all(keys.map((queryKey) => client.invalidateQueries({ queryKey })));
    }
    isRunning = false;
  };

  return (keys: QueryKey[] | 'all') => {
    for (const key of keys === 'all' ? [[]] : keys) waiting.set(JSON.stringify(key), key);
    void run();
  };
}
