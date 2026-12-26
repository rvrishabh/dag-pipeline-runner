import { EXAMPLES } from '../../src/examples';
import { expectConsistent, startEngine } from '../helpers/engine';

/** What each example promises: the tasks that don't succeed. */
const PROBLEMS: Record<string, Record<string, string>> = {
  'RNA-Seq (bad sample)': { 'count-genes': 'failed', report: 'skipped' },
  'First task fails': {
    download: 'failed',
    align: 'skipped',
    stats: 'skipped',
    report: 'skipped',
  },
  'Two of four samples fail': {
    'align-2': 'failed',
    'align-4': 'failed',
    'report-2': 'skipped',
    'report-4': 'skipped',
    merge: 'skipped',
  },
  'Separate groups': { 'mouse-align': 'failed', 'mouse-report': 'skipped' },
};

describe('Example pipelines', () => {
  let t: Awaited<ReturnType<typeof startEngine>>;
  beforeAll(async () => {
    t = await startEngine();
    t.startWorker();
    t.startWorker();
  });
  afterAll(() => t?.close());

  it('has a result written down for every example that fails', () => {
    const names = EXAMPLES.map(({ name }) => name);
    expect(new Set(names).size).toBe(names.length);
    expect(names).toEqual(expect.arrayContaining(Object.keys(PROBLEMS)));
  });

  it.each(EXAMPLES)('$name', async ({ name, tasks }) => {
    // The same graph, 100 times faster.
    const { id } = await t.queue(
      tasks.map((one) => ({
        ...one,
        config: { ...one.config, durationMs: one.config.durationMs / 100 },
      })),
    );
    const result = await t.waitUntilDone(id);
    const problems = PROBLEMS[name] ?? {};
    expect(result.status).toBe(PROBLEMS[name] ? 'failed' : 'succeeded');
    for (const { key, status } of result.tasks) {
      expect([key, status]).toEqual([key, problems[key] ?? 'succeeded']);
    }
    await expectConsistent(t, id);
  });
});
