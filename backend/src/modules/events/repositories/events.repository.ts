import { Injectable } from '@nestjs/common';
import { PrismaService, type Tx } from '../../../prisma/prisma.service';
import { CHANGE_CHANNEL, EventType } from '../event-types';

export interface NewEvent {
  type: EventType;
  message: string;
  taskRunId?: string;
  attempt?: number;
}

@Injectable()
export class EventsRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Records what changed and tells listeners. Always call this in the
   * transaction that makes the change: then history can't disagree with state,
   * and Postgres only delivers the notification if that transaction commits.
   */
  async append(tx: Tx, executionId: string, events: NewEvent[]) {
    if (events.length === 0) return;
    await tx.event.createMany({ data: events.map((event) => ({ ...event, executionId })) });
    await tx.$executeRaw`
      SELECT pg_notify(
        ${CHANGE_CHANNEL},
        json_build_object('executionId', id, 'pipelineId', pipeline_id)::text
      )
      FROM executions WHERE id = ${executionId}::uuid`;
  }

  findByExecution(executionId: string) {
    return this.prisma.event.findMany({
      where: { executionId },
      orderBy: { id: 'asc' },
      include: { taskRun: { select: { key: true } } },
    });
  }
}
