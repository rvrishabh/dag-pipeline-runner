import { ConfigService } from '@nestjs/config';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { AppModule } from '../../src/app.module';
import { configureApp, createHttpAdapter } from '../../src/app.setup';
import { createTestDatabase } from './test-database';

export const testConfig = (url: string) => ({
  get: (key: string) => ({ DATABASE_URL: url, WORKER_CONCURRENCY: 4 })[key],
});

/** `connectVia` can put something between the API and its database. */
export async function startApi(connectVia = (url: string) => Promise.resolve(url)) {
  const database = await createTestDatabase();
  const url = await connectVia(database.url);
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(ConfigService)
    .useValue(testConfig(url))
    .compile();
  const app = module.createNestApplication<NestFastifyApplication>(createHttpAdapter(), {
    logger: false,
  });
  configureApp(app);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();

  const request = async (method: 'GET' | 'POST', path: string, body?: unknown) => {
    const response = await app.inject({
      method,
      url: `/api/v1${path}`,
      ...(body === undefined ? {} : { payload: body as object }),
    });
    return { status: response.statusCode, body: response.json() };
  };

  return {
    app,
    database,
    get: (path: string) => request('GET', path),
    post: (path: string, body?: unknown) => request('POST', path, body),
    async close() {
      await app.close();
      await database.drop();
    },
  };
}

export const task = (key: string, dependsOn: string[] = [], config: object = {}) => ({
  key,
  name: key.toUpperCase(),
  config: { durationMs: 10, outcome: 'succeed', ...config },
  dependsOn,
});
