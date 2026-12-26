import type { CreateTaskDto } from '../../src/modules/pipelines/dto';
import { task } from '../helpers/api';
import { expectConsistent, startEngine } from '../helpers/engine';

type Task = ReturnType<typeof task>;
type Run = { startedAt: Date | null; finishedAt: Date | null };

/** The most tasks that were running at any one moment. */
function mostAtOnce(runs: Run[]) {
  const times = runs.map((run) => [+run.startedAt!, +run.finishedAt!] as const);
  return Math.max(
    ...times.map(([at]) => times.filter(([start, end]) => start <= at && at < end).length),
  );
}

const times = <T>(count: number, make: (i: number) => T) =>
  Array.from({ length: count }, (_, i) => make(i));
const fail = (errorMessage: string): Partial<CreateTaskDto['config']> => ({
  outcome: 'fail',
  errorMessage,
});

describe('Parallel tasks', () => {
  let t: Awaited<ReturnType<typeof startEngine>>;
  beforeEach(async () => (t = await startEngine({ leaseMs: 1_000, heartbeatMs: 200 })));
  afterEach(() => t?.close());

  const run = async (tasks: Task[]) => {
    const { id } = await t.queue(tasks);
    const execution = await t.waitUntilDone(id);
    await expectConsistent(t, id);
    return { ...execution, byKey: new Map(execution.tasks.map((one) => [one.key, one])) };
  };

  it('uses every slot of every worker when all tasks are independent', async () => {
    t.startWorker({ slots: 4 });
    t.startWorker({ slots: 4 });
    const { status, tasks } = await run(times(8, (i) => task(`t${i}`, [], { durationMs: 800 })));
    expect(status).toBe('succeeded');
    expect(mostAtOnce(tasks)).toBe(8);
  });

  it('gives the same result one task at a time as in parallel', async () => {
    t.startWorker({ slots: 1 });
    const { status, tasks } = await run([
      task('start'),
      ...times(4, (i) => task(`branch${i}`, ['start'], { durationMs: 20 })),
      task(
        'end',
        times(4, (i) => `branch${i}`),
      ),
    ]);
    expect([status, mostAtOnce(tasks)]).toEqual(['succeeded', 1]);
  });

  it('splits into 48 tasks and joins them again', async () => {
    times(3, () => t.startWorker({ slots: 8 }));
    const middle = times(48, (i) => `m${i}`);
    const { status, byKey } = await run([
      task('start'),
      ...middle.map((key) => task(key, ['start'])),
      task('end', middle),
    ]);
    expect([status, byKey.get('end')?.attempt]).toEqual(['succeeded', 1]);
  });

  it('lets a quick branch go on without waiting for a slow one', async () => {
    t.startWorker();
    const { byKey } = await run([
      task('slow', [], { durationMs: 1_000 }),
      task('quick1'),
      task('quick2', ['quick1']),
      task('quick3', ['quick2']),
      task('end', ['slow', 'quick3']),
    ]);
    expect(+byKey.get('quick3')!.finishedAt!).toBeLessThan(+byKey.get('slow')!.finishedAt!);
  });

  it('keeps healthy branches going when several others fail at once', async () => {
    t.startWorker({ slots: 6 });
    const { status, byKey } = await run([
      task('a', [], fail('a broke')),
      task('b', [], fail('b broke')),
      task('c', [], { durationMs: 200 }),
      task('after-a', ['a']),
      task('after-c', ['c']),
      task('needs-a-and-c', ['after-a', 'after-c']),
      task('needs-both', ['a', 'b']),
    ]);
    expect(status).toBe('failed');
    expect([...byKey.values()].map(({ key, status }) => [key, status])).toEqual([
      ['a', 'failed'],
      ['b', 'failed'],
      ['c', 'succeeded'],
      ['after-a', 'skipped'],
      ['after-c', 'succeeded'],
      ['needs-a-and-c', 'skipped'],
      ['needs-both', 'skipped'],
    ]);
    expect([byKey.get('a')?.errorMessage, byKey.get('b')?.errorMessage]).toEqual([
      'a broke',
      'b broke',
    ]);
    expect(byKey.get('needs-a-and-c')?.blockedByKey).toBe('a');
  });

  it('runs separate groups of tasks in one pipeline side by side', async () => {
    t.startWorker();
    const { status, byKey } = await run([
      task('a1', [], fail('stop')),
      task('a2', ['a1']),
      task('b1', [], { durationMs: 100 }),
      task('b2', ['b1']),
    ]);
    expect([status, byKey.get('a2')?.status, byKey.get('b2')?.status]).toEqual([
      'failed',
      'skipped',
      'succeeded',
    ]);
  });

  it('recovers every task of a worker that dies while running several', async () => {
    const { id } = await t.queue([
      ...times(4, (i) => task(`t${i}`)),
      task(
        'end',
        times(4, (i) => `t${i}`),
      ),
    ]);
    for (let i = 0; i < 4; i++) await t.claim('dead worker');
    t.startWorker();
    const { status, tasks } = await t.waitUntilDone(id);
    expect([status, ...tasks.map(({ attempt }) => attempt)]).toEqual(['succeeded', 2, 2, 2, 2, 1]);
    await expectConsistent(t, id);
  });

  it('runs two executions at the same time', async () => {
    t.startWorker();
    const slow = [task('a', [], { durationMs: 600 })];
    const queued = await Promise.all([t.queue(slow), t.queue(slow)]);
    const done = await Promise.all(queued.map(({ id }) => t.waitUntilDone(id)));
    expect(mostAtOnce(done.flatMap(({ tasks }) => tasks))).toBe(2);
  });
});
