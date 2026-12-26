import { setTimeout as sleep } from 'node:timers/promises';
import { Client } from 'pg';
import { startApi, task } from '../helpers/api';

describe('Executions API', () => {
  let api: Awaited<ReturnType<typeof startApi>>;
  let pipelineId: string;
  beforeAll(async () => {
    api = await startApi();
    const { body } = await api.post('/pipelines', {
      name: 'Example',
      tasks: [task('a'), task('b', ['a'])],
    });
    pipelineId = body.id;
  });
  afterAll(() => api?.close());

  it('queues an execution and shows it everywhere', async () => {
    const queued = await api.post(`/pipelines/${pipelineId}/executions`);
    expect(queued.status).toBe(202);
    expect(queued.body).toEqual({
      id: expect.any(String),
      pipelineId,
      status: 'queued',
      createdAt: expect.any(String),
    });
    const { id } = queued.body;

    const { body: execution } = await api.get(`/executions/${id}`);
    expect(execution).toMatchObject({ id, pipelineName: 'Example', startedAt: null });
    expect(execution.tasks).toEqual([
      expect.objectContaining({ key: 'a', status: 'ready', attempt: 0, dependsOn: [] }),
      expect.objectContaining({ key: 'b', status: 'pending', dependsOn: ['a'] }),
    ]);
    expect(execution.tasks[0]).not.toHaveProperty('workerId');

    const { body: events } = await api.get(`/executions/${id}/events`);
    expect(events.map((e: { type: string }) => e.type)).toEqual(['execution.queued', 'task.ready']);

    const { body: pipelines } = await api.get('/pipelines');
    expect(pipelines[0].latestExecution).toMatchObject({ id, status: 'queued' });
  });

  it('lists the newest execution first and creates one per request', async () => {
    const before = (await api.get(`/pipelines/${pipelineId}/executions`)).body.length;
    for (let i = 0; i < 3; i++) await api.post(`/pipelines/${pipelineId}/executions`);
    const { body } = await api.get(`/pipelines/${pipelineId}/executions`);
    expect(body).toHaveLength(before + 3);
    const times = body.map((e: { createdAt: string }) => e.createdAt);
    expect(times).toEqual([...times].sort().reverse());
  });

  it('returns 404 for unknown and malformed ids', async () => {
    const unknown = '0b8c1f5e-3c1c-4b43-9b57-0d8a4b1a2c3d';
    for (const id of [unknown, 'nope']) {
      expect((await api.post(`/pipelines/${id}/executions`)).status).toBe(404);
      expect((await api.get(`/pipelines/${id}/executions`)).status).toBe(404);
      expect((await api.get(`/executions/${id}`)).status).toBe(404);
      expect((await api.get(`/executions/${id}/events`)).status).toBe(404);
    }
  });
});

describe('Live updates', () => {
  it('announces changes, and ends when changes could be missed', async () => {
    const api = await startApi();
    const { body: pipeline } = await api.post('/pipelines', { name: 'Live', tasks: [task('a')] });
    await api.app.listen(0, '127.0.0.1');
    const url = `${await api.app.getUrl()}/api/v1/stream`;

    /** Connects like a browser: tries again until the server accepts. */
    const connect = async () => {
      let response = await fetch(url);
      while (response.status === 503) {
        await sleep(50);
        response = await fetch(url);
      }
      expect(response.headers.get('content-type')).toContain('text/event-stream');
      const stream = { received: '', hasEnded: false };
      void (async () => {
        for await (const chunk of response.body!) stream.received += Buffer.from(chunk).toString();
      })()
        .catch(() => undefined)
        .finally(() => (stream.hasEnded = true));
      return stream;
    };
    const waitUntil = async (isDone: () => boolean) => {
      for (let i = 0; i < 200 && !isDone(); i++) await sleep(25);
      expect(isDone()).toBe(true);
    };

    const first = await connect();
    await waitUntil(() => first.received.includes('event: ping'));
    const { body } = await api.post(`/pipelines/${pipeline.id}/executions`);
    const message = `data: {"executionId":"${body.id}","pipelineId":"${pipeline.id}"}`;
    await waitUntil(() => first.received.includes(message));

    const admin = new Client({ connectionString: api.database.url });
    await admin.connect();
    await admin.query(
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity
       WHERE datname = current_database() AND query LIKE 'LISTEN%'`,
    );
    await admin.end();
    await waitUntil(() => first.hasEnded);
    expect((await fetch(url)).status).toBe(503);

    const second = await connect();
    const later = await api.post(`/pipelines/${pipeline.id}/executions`);
    await waitUntil(() => second.received.includes(later.body.id));

    await api.close();
    await waitUntil(() => second.hasEnded);
  });
});
