import { setTimeout as sleep } from 'node:timers/promises';
import { task } from '../helpers/api';
import { expectConsistent, startEngine } from '../helpers/engine';

/** Small seeded generator, so a failing graph can be reproduced. */
function randomFrom(seed: number) {
  return () => {
    seed = (seed * 1_664_525 + 1_013_904_223) >>> 0;
    return seed / 2 ** 32;
  };
}

function randomTasks(random: () => number) {
  const keys = Array.from({ length: 1 + Math.floor(random() * 14) }, (_, i) => `t${i}`);
  return keys.map((key, i) =>
    task(
      key,
      keys.slice(0, i).filter(() => random() < 0.3),
      {
        durationMs: Math.floor(random() * 25),
        ...(random() < 0.15 ? { outcome: 'fail', errorMessage: 'random failure' } : {}),
      },
    ),
  );
}

/** Works out the right answer without the engine. */
function expectedStatuses(tasks: ReturnType<typeof randomTasks>) {
  const result: Record<string, string> = {};
  for (const { key, dependsOn, config } of tasks) {
    const canRun = dependsOn.every((dependency) => result[dependency] === 'succeeded');
    result[key] = !canRun ? 'skipped' : config.outcome === 'fail' ? 'failed' : 'succeeded';
  }
  return result;
}

describe('Random graphs with random failures', () => {
  const seed = Number(process.env.SEED ?? Date.now() % 100_000);

  it(`always end in the right state (SEED=${seed})`, async () => {
    const t = await startEngine();
    try {
      for (let i = 0; i < 3; i++) t.startWorker();
      const random = randomFrom(seed);
      const graphs = Array.from({ length: 60 }, () => randomTasks(random));
      const queued = await Promise.all(
        graphs.map(async (tasks) => ({ tasks, id: (await t.queue(tasks)).id })),
      );
      for (const { tasks, id } of queued) {
        await t.waitUntilDone(id);
        const { execution: _, ...statuses } = await t.statuses(id);
        expect(statuses).toEqual(expectedStatuses(tasks));
        await expectConsistent(t, id);
      }
    } finally {
      await t.close();
    }
  });

  it(`stay consistent while workers keep stopping (SEED=${seed})`, async () => {
    const t = await startEngine({ maxAttempts: 1_000 });
    try {
      const random = randomFrom(seed + 1);
      const graphs = Array.from({ length: 25 }, () => randomTasks(random));
      const queued = await Promise.all(
        graphs.map(async (tasks) => ({ tasks, id: (await t.queue(tasks)).id })),
      );
      for (let i = 0; i < 15; i++) {
        const worker = t.startWorker();
        await sleep(40);
        await worker.stop();
      }
      t.startWorker();
      for (const { tasks, id } of queued) {
        await t.waitUntilDone(id);
        const { execution: _, ...statuses } = await t.statuses(id);
        expect(statuses).toEqual(expectedStatuses(tasks));
        await expectConsistent(t, id);
      }
    } finally {
      await t.close();
    }
  });
});
