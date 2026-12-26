import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import type { CreatePipelineDto } from '../dto';

const WITH_TASKS = {
  tasks: {
    orderBy: { position: 'asc' },
    include: { dependencies: { include: { dependsOn: { select: { key: true } } } } },
  },
} satisfies Prisma.PipelineInclude;

export type PipelineWithTasks = Prisma.PipelineGetPayload<{ include: typeof WITH_TASKS }>;

@Injectable()
export class PipelinesRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Returns null when the name is already taken. */
  async create(input: CreatePipelineDto): Promise<string | null> {
    const id = randomUUID();
    const taskIds = new Map(input.tasks.map((task) => [task.key, randomUUID()]));
    const idOf = (key: string) => taskIds.get(key)!;
    try {
      await this.prisma.$transaction([
        this.prisma.pipeline.create({
          data: { id, name: input.name, description: input.description || null },
        }),
        this.prisma.pipelineTask.createMany({
          data: input.tasks.map(({ key, name, config }, position) => ({
            id: idOf(key),
            pipelineId: id,
            position,
            key,
            name,
            config: { ...config },
          })),
        }),
        this.prisma.pipelineTaskDependency.createMany({
          data: input.tasks.flatMap((task) =>
            task.dependsOn.map((key) => ({ taskId: idOf(task.key), dependsOnTaskId: idOf(key) })),
          ),
        }),
      ]);
      return id;
    } catch (error) {
      // Relying on the unique index is safe when two requests race.
      const isDuplicate =
        error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
      if (isDuplicate) return null;
      throw error;
    }
  }

  findAll() {
    return this.prisma.pipeline.findMany({
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      include: {
        _count: { select: { tasks: true } },
        executions: { orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 1 },
      },
    });
  }

  findById(id: string): Promise<PipelineWithTasks | null> {
    return this.prisma.pipeline.findUnique({ where: { id }, include: WITH_TASKS });
  }
}
