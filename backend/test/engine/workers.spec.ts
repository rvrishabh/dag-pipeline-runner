import { setTimeout as sleep } from 'node:timers/promises';
import type { TaskRunner } from '../../src/modules/engine/runners/task-runner.interface';
import { task } from '../helpers/api';
import { expectConsistent, startEngine } from '../helpers/engine';

describe('Workers', () => {
  let t: Awaited<ReturnType<typeof startEngine>>;
  beforeEach(async () => (t = await startEngine({ leaseMs: 1_000, heartbeatMs: 200 })));
  afterEach(() => t?.close());

  const never: TaskRunner = { run: () => new Promise(() => undefined) };

  it('runs independent tasks at the same time and dependent ones in order', async () => {
    t.startWorker();
    const slow = { durationMs: 400 };
    const { id } = await t.queue([
      task('start'),
      task('left', ['start'], slow),
      task('right', ['start'], slow),
      task('end', ['left', 'right']),
    ]);
    const { status, tasks } = await t.waitUntilDone(id);
    expect(status).toBe('succeeded');
    const [, left, right] = tasks;
    const overlap =
      Math.min(+left!.finishedAt!, +right!.finishedAt!) -
      Math.max(+left!.startedAt!, +right!.startedAt!);
    expect(overlap).toBeGreaterThan(200);
    await expectConsistent(t, id);
  });

  it('never runs more tasks at once than it has slots', async () => {
    let active = 0;
    let highest = 0;
    const runner: TaskRunner = {
      async run() {
        highest = Math.max(highest, ++active);
        await sleep(30);
        active--;
      },
    };
    t.startWorker({ slots: 3, runner });
    const { id } = await t.queue(Array.from({ length: 12 }, (_, i) => task(`t${i}`)));
    await t.waitUntilDone(id);
    expect(highest).toBe(3);
  });

  it('keeps a task that runs longer than its lease', async () => {
    t.startWorker();
    t.startWorker();
    const { id } = await t.queue([task('long', [], { durationMs: 2_500 })]);
    const { status, tasks } = await t.waitUntilDone(id);
    expect([status, tasks[0]?.attempt]).toEqual(['succeeded', 1]);
  });

  it('takes over from a worker that died', async () => {
    const { id } = await t.queue([task('a'), task('b', ['a'])]);
    await t.claim('dead-worker');
    t.startWorker();
    const { status, tasks } = await t.waitUntilDone(id);
    expect([status, tasks[0]?.attempt]).toEqual(['succeeded', 2]);
    await expectConsistent(t, id);
  });

  it('hands its tasks to another worker when it shuts down, without waiting for the lease', async () => {
    const stopping = t.startWorker();
    const { id } = await t.queue([task('a', [], { durationMs: 600 })]);
    await sleep(150);
    await stopping.stop();
    expect(await t.statuses(id)).toEqual({ execution: 'running', a: 'ready' });
    t.startWorker();
    expect((await t.waitUntilDone(id)).status).toBe('succeeded');
    await expectConsistent(t, id);
  });

  it('frees the slot when a runner ignores the abort signal', async () => {
    const stopping = t.startWorker({ runner: never });
    const { id } = await t.queue([task('a')]);
    await sleep(100);
    await stopping.stop();
    expect(await t.statuses(id)).toMatchObject({ a: 'ready' });
  });

  it('stops a task that was taken from it', async () => {
    let aborted = false;
    const runner: TaskRunner = {
      run: ({ signal }) =>
        new Promise((resolve) =>
          signal.addEventListener('abort', () => {
            aborted = true;
            resolve();
          }),
        ),
    };
    t.startWorker({ runner });
    const { id } = await t.queue([task('a')]);
    await sleep(100);
    await t.prisma
      .$executeRaw`UPDATE task_runs SET attempt = 2, worker_id = 'thief', lease_expires_at = now() + interval '1 hour'`;
    await sleep(500);
    expect(aborted).toBe(true);
    expect(await t.statuses(id)).toMatchObject({ a: 'running' });
  });

  it('records whatever a runner throws', async () => {
    const thrown = [new Error('bad\0 \ud800 text'), 'plain text', undefined, new Error('')];
    const runner: TaskRunner = {
      run: ({ config }) => {
        // eslint-disable-next-line @typescript-eslint/only-throw-error -- the point of the test
        throw thrown[config.durationMs];
      },
    };
    t.startWorker({ runner });
    const { id } = await t.queue(thrown.map((_, i) => task(`t${i}`, [], { durationMs: i })));
    const { status, tasks } = await t.waitUntilDone(id);
    expect(status).toBe('failed');
    expect(tasks.map((x) => x.errorMessage)).toEqual([
      'bad \ufffd text',
      'plain text',
      'undefined',
      'The task failed without a message',
    ]);
  });

  it('survives database errors while claiming, renewing, logging and saving', async () => {
    let failures = 12;
    const flaky = <T extends object>(target: T, methods: string[]): T =>
      new Proxy(target, {
        get(object, name) {
          const value = Reflect.get(object, name) as unknown;
          if (typeof value !== 'function') return value;
          const method = value.bind(object) as (...args: unknown[]) => unknown;
          return methods.includes(String(name))
            ? (...args: unknown[]) =>
                failures-- > 0 && failures % 2
                  ? Promise.reject(new Error('db down'))
                  : method(...args)
            : method;
        },
      });
    const { engine } = t;
    const finish = engine.finish.bind(engine);
    const log = engine.log.bind(engine);
    const flakyEngine = flaky({ finish, log }, ['finish', 'log']);
    engine.finish = (...args) => flakyEngine.finish(...args);
    engine.log = (...args) => flakyEngine.log(...args);
    t.startWorker({
      taskSource: flaky({ claimNext: (w: string) => t.engine.claimNext(w) }, ['claimNext']),
    });
    const { id } = await t.queue([task('a'), task('b', ['a']), task('c', ['b'])]);
    expect((await t.waitUntilDone(id)).status).toBe('succeeded');
    await expectConsistent(t, id);
  });

  it('does not leave a task running forever when its result can never be saved', async () => {
    t.engine.finish = () => Promise.reject(new Error('always fails'));
    t.startWorker();
    const { id } = await t.queue([task('a')]);
    const { status, tasks } = await t.waitUntilDone(id);
    expect([status, tasks[0]?.attempt]).toEqual(['failed', 3]);
  });
});
