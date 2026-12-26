import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { Prisma } from '../../../generated/prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { EventType } from '../../events/event-types';
import { EventsRepository } from '../../events/repositories/events.repository';
import type { PipelineWithTasks } from '../../pipelines/repositories/pipelines.repository';

const WITH_TASKS = {
  pipeline: { select: { name: true } },
  tasks: {
    orderBy: { position: 'asc' },
    include: { dependencies: { include: { dependsOn: { select: { key: true } } } } },
  },
} satisfies Prisma.ExecutionInclude;

export type ExecutionWithTasks = Prisma.ExecutionGetPayload<{ include: typeof WITH_TASKS }>;

@Injectable()
export class ExecutionsRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventsRepository,
  ) {}

  /** Copies the tasks, so later changes to the pipeline can't rewrite history. */
  queue(pipeline: PipelineWithTasks) {
    const taskRunIds = new Map(pipeline.tasks.map((task) => [task.key, randomUUID()]));
    const idOf = (key: string) => taskRunIds.get(key)!;

    return this.prisma.$transaction(async (tx) => {
      const execution = await tx.execution.create({ data: { pipelineId: pipeline.id } });
      const roots = pipeline.tasks.filter((task) => task.dependencies.length === 0);
      await tx.taskRun.createMany({
        data: pipeline.tasks.map((task) => ({
          id: idOf(task.key),
          executionId: execution.id,
          position: task.position,
          key: task.key,
          name: task.name,
          config: task.config as Prisma.InputJsonValue,
          ...(roots.includes(task) ? { status: 'ready', readyAt: execution.createdAt } : {}),
        })),
      });
      await tx.taskRunDependency.createMany({
        data: pipeline.tasks.flatMap((task) =>
          task.dependencies.map(({ dependsOn }) => ({
            taskRunId: idOf(task.key),
            dependsOnTaskRunId: idOf(dependsOn.key),
          })),
        ),
      });
      await this.events.append(tx, execution.id, [
        { type: EventType.ExecutionQueued, message: 'Execution queued' },
        ...roots.map((task) => ({
          type: EventType.TaskReady,
          message: `${task.name} is ready`,
          taskRunId: idOf(task.key),
          attempt: 0,
        })),
      ]);
      return execution;
    });
  }

  findLatest(pipelineId: string, limit: number) {
    return this.prisma.execution.findMany({
      where: { pipelineId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit,
    });
  }

  /** One snapshot, so the execution and its tasks always match each other. */
  async findById(id: string): Promise<ExecutionWithTasks | null> {
    const [execution] = await this.prisma.$transaction(
      [this.prisma.execution.findUnique({ where: { id }, include: WITH_TASKS })],
      { isolationLevel: 'RepeatableRead' },
    );
    return execution;
  }

  async exists(id: string) {
    return (await this.prisma.execution.count({ where: { id } })) > 0;
  }
}
