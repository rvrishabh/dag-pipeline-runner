import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import {
  DEFAULT_ENGINE_OPTIONS,
  ENGINE_OPTIONS,
  EngineOptions,
} from '../../src/modules/engine/engine.constants';
import { TASK_SOURCE, TaskSource } from '../../src/modules/engine/queue/task-source.interface';
import { EngineRepository } from '../../src/modules/engine/repositories/engine.repository';
import { SimulatedTaskRunner } from '../../src/modules/engine/runners/simulated-task.runner';
import { RecoveryService } from '../../src/modules/engine/services/recovery.service';
import { WorkerLoopService } from '../../src/modules/engine/services/worker-loop.service';
import { ExecutionsModule } from '../../src/modules/executions/executions.module';
import { ExecutionsService } from '../../src/modules/executions/executions.service';
import type { CreateTaskDto } from '../../src/modules/pipelines/dto';
import { PipelinesService } from '../../src/modules/pipelines/pipelines.service';
import { PrismaService } from '../../src/prisma/prisma.service';
import { WorkerModule } from '../../src/worker.module';
import { task, testConfig } from './api';
import { createTestDatabase } from './test-database';

const FAST: EngineOptions = {
  ...DEFAULT_ENGINE_OPTIONS,
  idlePollMs: 20,
  recoveryMs: 50,
  errorBackoffMs: 20,
};

/** The real engine on a real database. Workers start only when a test asks. */
export async function startEngine(overrides: Partial<EngineOptions> = {}) {
  const options = { ...FAST, ...overrides };
  const database = await createTestDatabase();
  const module = await Test.createTestingModule({ imports: [WorkerModule, ExecutionsModule] })
    .overrideProvider(ConfigService)
    .useValue(testConfig(database.url))
    .overrideProvider(ENGINE_OPTIONS)
    .useValue(options)
    .compile();
  Logger.overrideLogger(false);
  const find = { strict: false };
  const engine = module.get(EngineRepository, find);
  const executions = module.get(ExecutionsService, find);
  const pipelines = module.get(PipelinesService, find);
  const prisma = module.get(PrismaService, find);
  const source = module.get<TaskSource>(TASK_SOURCE, find);
  const running = new Set<{ stop(): Promise<void> }>();

  return {
    databaseUrl: database.url,
    engine,
    executions,
    prisma,
    recovery: module.get(RecoveryService, find),

    async queue(tasks: ReturnType<typeof task>[]) {
      const pipeline = await pipelines.create({
        name: randomUUID(),
        tasks: tasks as CreateTaskDto[],
      });
      return executions.queue(pipeline.id);
    },

    startWorker({ slots = 4, runner = new SimulatedTaskRunner(), taskSource = source } = {}) {
      const recovery = new RecoveryService(engine, options);
      const config = { get: () => slots } as unknown as ConfigService<never, true>;
      const worker = new WorkerLoopService(engine, recovery, taskSource, runner, options, config);
      worker.onApplicationBootstrap();
      recovery.onApplicationBootstrap();
      const started = {
        async stop() {
          await recovery.beforeApplicationShutdown();
          await worker.beforeApplicationShutdown();
        },
      };
      running.add(started);
      return started;
    },

    /** Claims by hand, playing the part of a worker. */
    async claim(workerId = 'manual') {
      const claimed = await source.claimNext(workerId);
      if (!claimed) throw new Error('Nothing to claim');
      return claimed;
    },

    async statuses(id: string) {
      const execution = await executions.findOne(id);
      return {
        execution: execution.status,
        ...Object.fromEntries(execution.tasks.map((t) => [t.key, t.status])),
      } as Record<string, string>;
    },

    async waitUntilDone(id: string, timeoutMs = 15_000) {
      const deadline = Date.now() + timeoutMs;
      for (;;) {
        const execution = await executions.findOne(id);
        if (execution.finishedAt) return execution;
        if (Date.now() > deadline) {
          throw new Error(`Still ${execution.status}: ${JSON.stringify(execution.tasks)}`);
        }
        await sleep(20);
      }
    },

    async close() {
      await Promise.all([...running].map((worker) => worker.stop()));
      await module.close();
      await database.drop();
    },
  };
}

type Engine = Awaited<ReturnType<typeof startEngine>>;

/** Checks everything that must hold for any finished execution. */
export async function expectConsistent({ executions }: Engine, id: string) {
  const execution = await executions.findOne(id);
  const byKey = new Map(execution.tasks.map((t) => [t.key, t]));
  const events = await executions.findEvents(id);

  const allSucceeded = execution.tasks.every((t) => t.status === 'succeeded');
  expect(execution.status).toBe(allSucceeded ? 'succeeded' : 'failed');
  const ends = execution.tasks.flatMap((t) => (t.finishedAt ? [t.finishedAt.getTime()] : []));
  expect(execution.finishedAt!.getTime()).toBeGreaterThanOrEqual(Math.max(...ends));

  for (const current of execution.tasks) {
    const parents = current.dependsOn.map((key) => byKey.get(key)!);
    const own = events.filter((e) => e.taskKey === current.key && e.type !== 'task.log');

    expect(own.at(-1)?.type).toBe(`task.${current.status}`);
    expect(own.filter((e) => e.type === 'task.ready').length).toBe(
      current.status === 'skipped' ? 0 : 1,
    );
    expect(own.filter((e) => e.type === 'task.started').length).toBe(current.attempt);

    if (current.status === 'skipped') {
      expect(current.startedAt).toBeNull();
      expect(parents.some((p) => p.status !== 'succeeded')).toBe(true);
      expect(byKey.get(current.blockedByKey!)?.status).toBe('failed');
    } else {
      for (const parent of parents) {
        expect(parent.status).toBe('succeeded');
        expect(current.startedAt!.getTime()).toBeGreaterThanOrEqual(parent.finishedAt!.getTime());
      }
      expect(current.finishedAt!.getTime()).toBeGreaterThanOrEqual(current.startedAt!.getTime());
    }
  }
  const count = (type: string) => events.filter((e) => e.type === type).length;
  expect([count('execution.queued'), count('execution.started')]).toEqual([1, 1]);
  expect(count('execution.succeeded') + count('execution.failed')).toBe(1);
  expect(events.at(-1)?.type).toBe(`execution.${execution.status}`);
}
