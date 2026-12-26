import 'reflect-metadata';
import { Logger, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppConfigModule } from './config/config.module';
import { ExecutionsModule } from './modules/executions/executions.module';
import { ExecutionsService } from './modules/executions/executions.service';
import type { CreatePipelineDto, CreateTaskDto } from './modules/pipelines/dto';
import { PipelinesModule } from './modules/pipelines/pipelines.module';
import { PipelinesService } from './modules/pipelines/pipelines.service';
import { PrismaModule } from './prisma/prisma.module';

const task = (
  key: string,
  name: string,
  seconds: number,
  dependsOn: string[] = [],
  errorMessage?: string,
): CreateTaskDto => ({
  key,
  name,
  config: {
    durationMs: seconds * 1000,
    outcome: errorMessage ? 'fail' : 'succeed',
    ...(errorMessage ? { errorMessage } : {}),
  },
  dependsOn,
});

const rnaSeq = (countGenes: CreateTaskDto): CreateTaskDto[] => [
  task('quality-check', 'Quality check', 3),
  task('trim', 'Trim', 4, ['quality-check']),
  task('align', 'Align', 8, ['trim']),
  countGenes,
  task('align-stats', 'Align stats', 5, ['align']),
  task('report', 'Report', 3, ['count-genes', 'align-stats']),
];

const SAMPLES = [1, 2, 3, 4];

const EXAMPLES: CreatePipelineDto[] = [
  {
    name: 'RNA-Seq (bad sample)',
    description: 'Count genes fails, so Report is skipped while Align stats still finishes',
    tasks: rnaSeq(
      task('count-genes', 'Count genes', 2, ['align'], 'Out of memory: sample needs 64 GB'),
    ),
  },
  {
    name: 'RNA-Seq analysis',
    description: 'From raw reads to a report',
    tasks: rnaSeq(task('count-genes', 'Count genes', 6, ['align'])),
  },
  {
    name: 'Variant calling (4 samples)',
    description: 'Four samples run in parallel, then their results are merged',
    tasks: [
      ...SAMPLES.map((n) => task(`trim-${n}`, `Trim sample ${n}`, 2 + n)),
      ...SAMPLES.map((n) => task(`align-${n}`, `Align sample ${n}`, 5, [`trim-${n}`])),
      task(
        'merge',
        'Merge variants',
        3,
        SAMPLES.map((n) => `align-${n}`),
      ),
      task('plots', 'Draw plots', 4, ['merge']),
      task('report', 'Write report', 3, ['merge']),
    ],
  },
];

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
    for (const example of EXAMPLES.filter(({ name }) => !existing.has(name))) {
      const { id } = await pipelines.create(example);
      await app.get(ExecutionsService, { strict: false }).queue(id);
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
