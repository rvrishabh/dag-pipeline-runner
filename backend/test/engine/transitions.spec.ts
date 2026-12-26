import { task } from '../helpers/api';
import { expectConsistent, startEngine } from '../helpers/engine';

/** Drives the engine one step at a time, without workers. */
describe('Engine transitions', () => {
  let t: Awaited<ReturnType<typeof startEngine>>;
  beforeAll(async () => (t = await startEngine({ leaseMs: 60_000 })));
  afterAll(() => t?.close());
  afterEach(() => t.prisma.pipeline.deleteMany());

  const succeeded = { status: 'succeeded' } as const;
  const failed = { status: 'failed', errorMessage: 'Out of memory' } as const;
  const expire = () =>
    t.prisma
      .$executeRaw`UPDATE task_runs SET lease_expires_at = now() - interval '1 second' WHERE status = 'running'`;

  it('starts with only the tasks that depend on nothing', async () => {
    const { id } = await t.queue([task('a'), task('b', ['a']), task('c')]);
    expect(await t.statuses(id)).toEqual({
      execution: 'queued',
      a: 'ready',
      b: 'pending',
      c: 'ready',
    });
  });

  it('records the correct time, whatever the time zone of the database', async () => {
    const { id } = await t.queue([task('a')]);
    await t.engine.finish(await t.claim(), succeeded);
    const { createdAt, startedAt, finishedAt, tasks } = await t.executions.findOne(id);
    const events = await t.executions.findEvents(id);
    const times = [createdAt, startedAt, finishedAt, tasks[0]!.startedAt, tasks[0]!.finishedAt];
    for (const time of [...times, ...events.map((event) => event.createdAt)]) {
      expect(Math.abs(time!.getTime() - Date.now())).toBeLessThan(10_000);
    }
  });

  it('gives each task to exactly one of many simultaneous claims', async () => {
    await t.queue(Array.from({ length: 30 }, (_, i) => task(`t${i}`)));
    const claims = await Promise.all(
      Array.from({ length: 60 }, (_, i) => t.engine.claimNext(`w${i}`)),
    );
    const ids = claims.flatMap((claim) => (claim ? [claim.id] : []));
    expect(ids).toHaveLength(30);
    expect(new Set(ids).size).toBe(30);
  });

  it('releases a child exactly once when its parents finish at the same moment', async () => {
    for (let round = 0; round < 40; round++) {
      const parents = ['a', 'b', 'c', 'd'];
      const { id } = await t.queue([...parents.map((key) => task(key)), task('child', parents)]);
      const claims = await Promise.all(parents.map((_, i) => t.claim(`w${i}`)));
      await Promise.all(claims.map((claim) => t.engine.finish(claim, succeeded)));
      expect(await t.statuses(id)).toMatchObject({ execution: 'running', child: 'ready' });
      await t.engine.finish(await t.claim(), succeeded);
      await expectConsistent(t, id);
    }
  });

  it('settles correctly when parents succeed and fail at the same moment', async () => {
    for (let round = 0; round < 30; round++) {
      const { id } = await t.queue([task('a'), task('b'), task('child', ['a', 'b'])]);
      const claims = [await t.claim(), await t.claim()];
      await Promise.all([
        t.engine.finish(claims[0]!, succeeded),
        t.engine.finish(claims[1]!, failed),
      ]);
      expect(await t.statuses(id)).toMatchObject({ execution: 'failed', child: 'skipped' });
      await expectConsistent(t, id);
    }
  });

  it('skips everything downstream of a failure and lets other branches finish', async () => {
    const { id } = await t.queue([
      task('a'),
      task('b', ['a']),
      task('c', ['b']),
      task('other'),
      task('after-other', ['other']),
      task('joined', ['c', 'after-other']),
    ]);
    const claims = [await t.claim(), await t.claim()];
    const byKey = (key: string) => claims.find((claim) => claim.key === key)!;
    await t.engine.finish(byKey('a'), failed);
    expect(await t.statuses(id)).toEqual({
      execution: 'running',
      a: 'failed',
      b: 'skipped',
      c: 'skipped',
      joined: 'skipped',
      other: 'running',
      'after-other': 'pending',
    });
    await t.engine.finish(byKey('other'), succeeded);
    await t.engine.finish(await t.claim(), succeeded);
    expect(await t.statuses(id)).toMatchObject({ execution: 'failed', 'after-other': 'succeeded' });
    await expectConsistent(t, id);

    const { tasks } = await t.executions.findOne(id);
    expect(tasks.find((x) => x.key === 'a')?.errorMessage).toBe('Out of memory');
    expect(tasks.find((x) => x.key === 'joined')?.blockedByKey).toBe('a');
  });

  it('keeps executions of the same pipeline apart', async () => {
    const first = await t.queue([task('a'), task('b', ['a'])]);
    const second = await t.executions.queue(first.pipelineId);
    const claim = await t.claim();
    expect(claim.executionId).toBe(first.id);
    await t.engine.finish(claim, failed);
    expect(await t.statuses(first.id)).toMatchObject({ execution: 'failed' });
    expect(await t.statuses(second.id)).toEqual({ execution: 'queued', a: 'ready', b: 'pending' });
  });

  describe('when a worker dies', () => {
    it('leaves a task alone while its lease is valid', async () => {
      await t.queue([task('a')]);
      const claim = await t.claim();
      expect(await t.engine.findExpired()).toEqual([]);
      expect(await t.engine.recover(claim)).toBeNull();
    });

    it('retries the task, then fails it after 3 attempts', async () => {
      const { id } = await t.queue([task('a'), task('b', ['a'])]);
      for (const attempt of [1, 2, 3]) {
        expect((await t.claim()).attempt).toBe(attempt);
        await expire();
        await t.recovery.sweep();
      }
      const { status, tasks } = await t.executions.findOne(id);
      expect(status).toBe('failed');
      expect(tasks[0]).toMatchObject({
        status: 'failed',
        errorMessage: 'Worker stopped responding (3 attempts)',
      });
      expect(tasks[1]).toMatchObject({ status: 'skipped', blockedByKey: 'a' });
      await expectConsistent(t, id);
    });

    it('recovers a task once when several workers notice together', async () => {
      const { id } = await t.queue([task('a')]);
      const claim = await t.claim();
      await expire();
      const outcomes = await Promise.all(Array.from({ length: 8 }, () => t.engine.recover(claim)));
      expect(outcomes.filter(Boolean)).toEqual(['requeued']);
      const events = await t.executions.findEvents(id);
      expect(events.filter((e) => e.type === 'task.requeued')).toHaveLength(1);
    });

    it('ignores a late result, log line and renewal from the old worker', async () => {
      const { id } = await t.queue([task('a'), task('b', ['a'])]);
      const old = await t.claim('old');
      await expire();
      await t.recovery.sweep();
      const current = await t.claim('new');
      const before = await t.executions.findEvents(id);

      expect(await t.engine.renewLease(old)).toBe(false);
      expect(await t.engine.finish(old, failed)).toBe(false);
      await t.engine.log(old, 'too late');
      expect(await t.executions.findEvents(id)).toEqual(before);
      expect(await t.statuses(id)).toMatchObject({ a: 'running', b: 'pending' });

      expect(await t.engine.finish(current, succeeded)).toBe(true);
      expect(await t.engine.finish(current, succeeded)).toBe(false);
    });

    it('settles a race between a finishing worker and recovery', async () => {
      for (let round = 0; round < 30; round++) {
        const { id } = await t.queue([task('a'), task('b', ['a'])]);
        const claim = await t.claim();
        await expire();
        const [saved, recovered] = await Promise.all([
          t.engine.finish(claim, succeeded),
          t.engine.recover(claim),
        ]);
        expect([saved, recovered]).toEqual(saved ? [true, null] : [false, 'requeued']);
        expect(await t.statuses(id)).toMatchObject(
          saved ? { a: 'succeeded', b: 'ready' } : { a: 'ready', b: 'pending' },
        );
        await t.prisma.pipeline.deleteMany();
      }
    });
  });

  it('changes nothing if any part of finishing fails', async () => {
    const { id } = await t.queue([task('a'), task('b', ['a'])]);
    const claim = await t.claim();
    const before = await t.executions.findEvents(id);
    await t.prisma
      .$executeRaw`ALTER TABLE events ADD CONSTRAINT boom CHECK (type <> 'task.ready') NOT VALID`;
    try {
      await expect(t.engine.finish(claim, succeeded)).rejects.toThrow();
    } finally {
      await t.prisma.$executeRaw`ALTER TABLE events DROP CONSTRAINT boom`;
    }
    expect(await t.statuses(id)).toEqual({ execution: 'running', a: 'running', b: 'pending' });
    expect(await t.executions.findEvents(id)).toEqual(before);
    expect(await t.engine.finish(claim, succeeded)).toBe(true);
  });
});
