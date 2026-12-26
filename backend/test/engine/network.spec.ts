import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../src/prisma/prisma.service';
import { startApi, task, testConfig } from '../helpers/api';
import { expectConsistent, startEngine } from '../helpers/engine';
import { createLink } from '../helpers/network';

describe('When the network to the database goes silent', () => {
  it('recovers a task whose worker vanished in the middle of saving', async () => {
    const t = await startEngine({ leaseMs: 1_000, heartbeatMs: 200 });
    const link = await createLink(t.databaseUrl);
    const lost = new PrismaService(testConfig(link.url) as unknown as ConfigService<never, true>);

    const { id } = await t.queue([task('a'), task('b', ['a'])]);
    await t.claim('lost worker');
    // The lost worker holds the lock that every other change to this execution needs.
    const saving = lost.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM executions WHERE id = ${id}::uuid FOR NO KEY UPDATE`;
      link.goSilent();
      await tx.$queryRaw`SELECT 1`;
    });
    saving.catch(() => undefined);

    t.startWorker();
    expect((await t.waitUntilDone(id)).status).toBe('succeeded');
    await expectConsistent(t, id);

    await expect(saving).rejects.toThrow();
    await link.close();
    await lost.$disconnect();
    await t.close();
  }, 30_000);

  it('answers 503 while the database is silent or gone, and works again afterwards', async () => {
    let link: Awaited<ReturnType<typeof createLink>>;
    const api = await startApi(async (url) => (link = await createLink(url)).url);
    expect((await api.get('/pipelines')).status).toBe(200);

    link!.goSilent();
    const started = Date.now();
    const [read, write] = await Promise.all([
      api.get('/pipelines'),
      api.post('/pipelines', { name: 'Lost', tasks: [task('a')] }),
    ]);
    // The browser gives up after 10 seconds, so the answer has to come first.
    expect(Date.now() - started).toBeLessThan(10_000);
    for (const { status, body } of [read, write]) {
      expect(status).toBe(503);
      expect(body.error.code).toBe('SERVICE_UNAVAILABLE');
    }

    link!.recover();
    expect((await api.get('/pipelines')).status).toBe(200);

    await link!.close();
    for (const path of ['/pipelines', '/health']) {
      expect((await api.get(path)).status).toBe(503);
    }
    await api.close();
  }, 30_000);
});
