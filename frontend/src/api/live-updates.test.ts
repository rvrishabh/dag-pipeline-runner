import { QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { startLiveUpdates } from './live-updates';

class FakeEventSource extends EventTarget {
  static all: FakeEventSource[] = [];
  static get last() {
    return this.all.at(-1)!;
  }
  isClosed = false;
  constructor() {
    super();
    FakeEventSource.all.push(this);
  }
  close() {
    this.isClosed = true;
  }
  send(type: string, data?: unknown) {
    this.dispatchEvent(new MessageEvent(type, { data: JSON.stringify(data) }));
  }
}

const client = new QueryClient();
const onStatus = vi.fn();
let stop: () => void;
const spyOnRefetch = () => vi.spyOn(client, 'invalidateQueries').mockResolvedValue();
let invalidate: ReturnType<typeof spyOnRefetch>;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('EventSource', FakeEventSource);
  FakeEventSource.all = [];
  onStatus.mockClear();
  invalidate = spyOnRefetch();
  stop = startLiveUpdates(client, onStatus);
});
afterEach(() => {
  stop();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const refetched = () => invalidate.mock.calls.map(([filters]) => filters?.queryKey);

it('refetches everything on connection and resync', async () => {
  FakeEventSource.last.send('open');
  await vi.advanceTimersByTimeAsync(0);
  FakeEventSource.last.send('resync', {});
  await vi.advanceTimersByTimeAsync(0);
  expect(refetched()).toEqual([[], []]);
  expect(onStatus).toHaveBeenLastCalledWith(true);
});

it('refetches only what a change affects', async () => {
  FakeEventSource.last.send('execution.changed', { executionId: 'e', pipelineId: 'p' });
  await vi.advanceTimersByTimeAsync(0);
  expect(refetched()).toEqual([
    ['execution', 'e'],
    ['events', 'e'],
    ['history', 'p'],
    ['pipelines'],
  ]);
});

it('combines a burst, and still refetches for a change that arrives during a refetch', async () => {
  let finish = () => {};
  invalidate.mockImplementation(() => new Promise<void>((resolve) => (finish = resolve)));
  const change = { executionId: 'e', pipelineId: 'p' };
  FakeEventSource.last.send('resync', {});
  for (let i = 0; i < 50; i++) FakeEventSource.last.send('execution.changed', change);
  expect(invalidate).toHaveBeenCalledTimes(1);
  finish();
  await vi.advanceTimersByTimeAsync(0);
  expect(invalidate).toHaveBeenCalledTimes(5);
});

it('reconnects after an error and after a long silence', async () => {
  FakeEventSource.last.send('error');
  expect(onStatus).toHaveBeenLastCalledWith(false);
  await vi.advanceTimersByTimeAsync(2_000);
  expect(FakeEventSource.all).toHaveLength(2);

  FakeEventSource.last.send('open');
  await vi.advanceTimersByTimeAsync(30_000);
  FakeEventSource.last.send('ping', {});
  await vi.advanceTimersByTimeAsync(30_000);
  expect(FakeEventSource.all).toHaveLength(2);
  await vi.advanceTimersByTimeAsync(10_000);
  expect(FakeEventSource.all).toHaveLength(3);
  expect(FakeEventSource.all[1]!.isClosed).toBe(true);
});

it('tries again when a connection never opens', async () => {
  await vi.advanceTimersByTimeAsync(5_000);
  expect(onStatus).toHaveBeenLastCalledWith(false);
  expect(FakeEventSource.all).toHaveLength(2);
});

it('closes the connection while the tab is hidden', () => {
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  document.dispatchEvent(new Event('visibilitychange'));
  expect(FakeEventSource.last.isClosed).toBe(true);
  hidden.mockReturnValue(false);
  document.dispatchEvent(new Event('visibilitychange'));
  expect(FakeEventSource.all).toHaveLength(2);
});
