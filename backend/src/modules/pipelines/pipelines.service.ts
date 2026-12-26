import { HttpStatus, Injectable } from '@nestjs/common';
import { AppException } from '../../common/errors/app.exception';
import { ErrorCode } from '../../common/errors/error-codes';
import type { CreatePipelineDto, PipelineDto, PipelineListItemDto } from './dto';
import { findGraphProblem, GraphProblem } from './graph/pipeline-graph';
import { PipelinesRepository, PipelineWithTasks } from './repositories/pipelines.repository';
import type { TaskConfig } from './task-config';

@Injectable()
export class PipelinesService {
  constructor(private readonly pipelines: PipelinesRepository) {}

  async create(input: CreatePipelineDto): Promise<PipelineDto> {
    const problem = findGraphProblem(input.tasks);
    if (problem) throw toException(problem);

    const id = await this.pipelines.create(input);
    if (!id) {
      throw new AppException(
        HttpStatus.CONFLICT,
        ErrorCode.PipelineNameTaken,
        `A pipeline named "${input.name}" already exists`,
      );
    }
    return this.findOne(id);
  }

  async findAll(): Promise<PipelineListItemDto[]> {
    const pipelines = await this.pipelines.findAll();
    return pipelines.map(({ _count, executions, ...pipeline }) => ({
      ...pipeline,
      taskCount: _count.tasks,
      latestExecution: executions[0] ?? null,
    }));
  }

  async findOne(id: string): Promise<PipelineDto> {
    const pipeline = await this.pipelines.findById(id);
    if (!pipeline) throw AppException.notFound('Pipeline');
    return toDto(pipeline);
  }
}

function toDto({ tasks, ...pipeline }: PipelineWithTasks): PipelineDto {
  return {
    ...pipeline,
    tasks: tasks.map(({ key, name, config, dependencies }) => ({
      key,
      name,
      config: config as unknown as TaskConfig,
      dependsOn: dependencies.map((dependency) => dependency.dependsOn.key),
    })),
  };
}

function toException(problem: GraphProblem): AppException {
  switch (problem.kind) {
    case 'cycle':
      return new AppException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.PipelineHasCycle,
        `Tasks form a cycle: ${problem.path.join(', ')}`,
        { cycle: problem.path },
      );
    case 'unknown-dependency':
      return new AppException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.UnknownDependency,
        `Task "${problem.key}" depends on "${problem.dependency}", which doesn't exist`,
        { task: problem.key, dependency: problem.dependency },
      );
    case 'duplicate-key':
      return AppException.validation([
        { field: `tasks.${problem.index}.key`, message: `Task key "${problem.key}" is used twice` },
      ]);
    case 'duplicate-dependency':
      return AppException.validation([
        {
          field: `tasks.${problem.index}.dependsOn`,
          message: `Task "${problem.key}" lists "${problem.dependency}" twice`,
        },
      ]);
  }
}
