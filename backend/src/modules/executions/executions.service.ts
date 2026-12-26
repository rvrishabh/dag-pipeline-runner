import { Injectable } from '@nestjs/common';
import { AppException } from '../../common/errors/app.exception';
import { EventsRepository } from '../events/repositories/events.repository';
import type { ExecutionSummaryDto } from '../pipelines/dto';
import { PipelinesRepository } from '../pipelines/repositories/pipelines.repository';
import type { EventDto, ExecutionDto, QueuedExecutionDto } from './dto';
import { ExecutionsRepository } from './repositories/executions.repository';

const HISTORY_LIMIT = 50;

@Injectable()
export class ExecutionsService {
  constructor(
    private readonly executions: ExecutionsRepository,
    private readonly pipelines: PipelinesRepository,
    private readonly events: EventsRepository,
  ) {}

  async queue(pipelineId: string): Promise<QueuedExecutionDto> {
    const { id, status, createdAt } = await this.executions.queue(
      await this.getPipeline(pipelineId),
    );
    return { id, pipelineId, status, createdAt };
  }

  async findByPipeline(pipelineId: string): Promise<ExecutionSummaryDto[]> {
    await this.getPipeline(pipelineId);
    return this.executions.findLatest(pipelineId, HISTORY_LIMIT);
  }

  async findOne(id: string): Promise<ExecutionDto> {
    const execution = await this.executions.findById(id);
    if (!execution) throw AppException.notFound('Execution');
    const { pipeline, tasks, ...rest } = execution;
    return {
      ...rest,
      pipelineName: pipeline.name,
      tasks: tasks.map((task) => ({
        id: task.id,
        key: task.key,
        name: task.name,
        status: task.status,
        attempt: task.attempt,
        startedAt: task.startedAt,
        finishedAt: task.finishedAt,
        errorMessage: task.errorMessage,
        blockedByKey: task.blockedByKey,
        dependsOn: task.dependencies.map((dependency) => dependency.dependsOn.key),
      })),
    };
  }

  async findEvents(id: string): Promise<EventDto[]> {
    if (!(await this.executions.exists(id))) throw AppException.notFound('Execution');
    const events = await this.events.findByExecution(id);
    return events.map((event) => ({
      id: event.id.toString(),
      type: event.type,
      taskKey: event.taskRun?.key ?? null,
      attempt: event.attempt,
      message: event.message,
      createdAt: event.createdAt,
    }));
  }

  private async getPipeline(id: string) {
    const pipeline = await this.pipelines.findById(id);
    if (!pipeline) throw AppException.notFound('Pipeline');
    return pipeline;
  }
}
