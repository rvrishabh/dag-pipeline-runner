import 'reflect-metadata';
import { Logger, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppConfigModule } from './config/config.module';
import { EXAMPLES } from './examples';
import { ExecutionsModule } from './modules/executions/executions.module';
import { ExecutionsService } from './modules/executions/executions.service';
import { PipelinesModule } from './modules/pipelines/pipelines.module';
import { PipelinesService } from './modules/pipelines/pipelines.service';
import { PrismaModule } from './prisma/prisma.module';

@Module({ imports: [AppConfigModule, PrismaModule, PipelinesModule, ExecutionsModule] })
class SeedModule {}

/** Safe to run on every start: an example that already exists is left alone. */
async function seed() {
  const app = await NestFactory.createApplicationContext(SeedModule, {
    logger: ['error', 'warn', 'log'],
    abortOnError: false,
  });
  try {
    const pipelines = app.get(PipelinesService, { strict: false });
    const existing = new Set((await pipelines.findAll()).map(({ name }) => name));
    // The list shows the newest first, so the simplest example is created last.
    for (const { runAtStart, ...example } of [...EXAMPLES].reverse()) {
      if (existing.has(example.name)) continue;
      const { id } = await pipelines.create(example);
      if (runAtStart) await app.get(ExecutionsService, { strict: false }).queue(id);
      Logger.log(`Created "${example.name}"`, 'Seed');
    }
  } finally {
    await app.close();
  }
}

seed().catch((error: unknown) => {
  Logger.error(error, 'Seed');
  process.exit(1);
});
