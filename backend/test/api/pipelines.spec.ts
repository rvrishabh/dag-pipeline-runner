import { startApi, task } from '../helpers/api';

describe('Pipelines API', () => {
  let api: Awaited<ReturnType<typeof startApi>>;
  beforeAll(async () => (api = await startApi()));
  afterAll(() => api.close());

  const valid = (name: string) => ({ name, tasks: [task('a'), task('b', ['a'])] });

  it('creates a pipeline and returns it unchanged, in the given task order', async () => {
    const tasks = [task('z'), task('m', ['z']), task('a', ['z', 'm'])];
    const created = await api.post('/pipelines', { name: '  Order  ', tasks });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ name: 'Order', description: null });
    const { body } = await api.get(`/pipelines/${created.body.id}`);
    expect(body.tasks.map((t: { key: string }) => t.key)).toEqual(['z', 'm', 'a']);
    expect(body.tasks[2].dependsOn.sort()).toEqual(['m', 'z']);
    expect(body.tasks[0].config).toEqual({ durationMs: 10, outcome: 'succeed' });
  });

  it('lists a pipeline that has never run', async () => {
    const { body: created } = await api.post('/pipelines', valid('Never run'));
    const { body } = await api.get('/pipelines');
    expect(body.find((p: { id: string }) => p.id === created.id)).toMatchObject({
      taskCount: 2,
      latestExecution: null,
    });
  });

  it('allows only one of two simultaneous requests with the same name', async () => {
    const results = await Promise.all(
      Array.from({ length: 5 }, () => api.post('/pipelines', valid('Race'))),
    );
    expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409, 409, 409]);
    expect(results.find((r) => r.status === 409)?.body.error.code).toBe('PIPELINE_NAME_TAKEN');
  });

  it('names the tasks in a cycle', async () => {
    const { status, body } = await api.post('/pipelines', {
      name: 'Cycle',
      tasks: [task('a', ['b']), task('b', ['a'])],
    });
    expect(status).toBe(400);
    expect(body.error).toMatchObject({
      code: 'PIPELINE_HAS_CYCLE',
      message: 'Tasks form a cycle: a, b, a',
      details: { cycle: ['a', 'b', 'a'] },
    });
  });

  it('rejects an unknown dependency', async () => {
    const { status, body } = await api.post('/pipelines', { name: 'U', tasks: [task('a', ['x'])] });
    expect([status, body.error.code]).toEqual([400, 'UNKNOWN_DEPENDENCY']);
  });

  const fail = { outcome: 'fail' };
  it.each<[string, unknown, string]>([
    ['no body', {}, 'name'],
    ['blank name', { name: '   ', tasks: [task('a')] }, 'name'],
    ['long name', { name: 'x'.repeat(101), tasks: [task('a')] }, 'name'],
    ['no tasks', { name: 'x', tasks: [] }, 'tasks'],
    ['tasks is not a list', { name: 'x', tasks: 'a' }, 'tasks'],
    ['empty task', { name: 'x', tasks: [null] }, 'tasks.0'],
    [
      'too many tasks',
      { name: 'x', tasks: Array.from({ length: 51 }, (_, i) => task(`t${i}`)) },
      'tasks',
    ],
    ['bad key', { name: 'x', tasks: [task('Bad Key')] }, 'tasks.0.key'],
    ['repeated key', { name: 'x', tasks: [task('a'), task('a')] }, 'tasks.1.key'],
    [
      'repeated dependency',
      { name: 'x', tasks: [task('a'), task('b', ['a', 'a'])] },
      'tasks.1.dependsOn',
    ],
    [
      'negative duration',
      { name: 'x', tasks: [task('a', [], { durationMs: -1 })] },
      'tasks.0.config.durationMs',
    ],
    [
      'huge duration',
      { name: 'x', tasks: [task('a', [], { durationMs: 1e9 })] },
      'tasks.0.config.durationMs',
    ],
    [
      'text duration',
      { name: 'x', tasks: [task('a', [], { durationMs: '5' })] },
      'tasks.0.config.durationMs',
    ],
    [
      'failure without a message',
      { name: 'x', tasks: [task('a', [], fail)] },
      'tasks.0.config.errorMessage',
    ],
    ['no config', { name: 'x', tasks: [{ key: 'a', name: 'a', dependsOn: [] }] }, 'tasks.0.config'],
    ['unknown field', { name: 'x', tasks: [task('a')], admin: true }, 'admin'],
    ['NUL character', { name: 'a\0b', tasks: [task('a')] }, 'name'],
    [
      'broken surrogate',
      { name: 'x', tasks: [task('a', [], { ...fail, errorMessage: '\ud800' })] },
      'tasks.0.config.errorMessage',
    ],
  ])('rejects: %s', async (_case, input, field) => {
    const { status, body } = await api.post('/pipelines', input);
    expect(status).toBe(400);
    expect(body.error.code).toBe('VALIDATION_FAILED');
    expect(body.error.details.fields.map((f: { field: string }) => f.field)).toContain(field);
  });

  it('stores text exactly as given', async () => {
    const name = `Robert'); DROP TABLE pipelines;-- 🧬 <b>`;
    const { body } = await api.post('/pipelines', valid(name));
    expect(body.name).toBe(name);
  });

  it('returns 404 for unknown and malformed ids, and unknown routes', async () => {
    for (const path of [
      '/pipelines/0b8c1f5e-3c1c-4b43-9b57-0d8a4b1a2c3d',
      '/pipelines/nope',
      '/nope',
    ]) {
      const { status, body } = await api.get(path);
      expect([status, body.error.code]).toEqual([404, 'NOT_FOUND']);
    }
  });

  it('returns 400 for malformed JSON', async () => {
    const response = await api.app.inject({
      method: 'POST',
      url: '/api/v1/pipelines',
      headers: { 'content-type': 'application/json' },
      payload: '{"name":',
    });
    expect([response.statusCode, response.json().error.code]).toEqual([400, 'BAD_REQUEST']);
  });

  it('reports healthy', async () => {
    expect(await api.get('/health')).toEqual({ status: 200, body: { status: 'ok' } });
  });
});
