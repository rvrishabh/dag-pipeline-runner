import { ApiProperty } from '@nestjs/swagger';
import { ExecutionStatus, TaskRunStatus } from '../../../generated/prisma/enums';
import { ExecutionSummaryDto } from '../../pipelines/dto';

export class TaskRunDto {
  @ApiProperty() id: string;
  @ApiProperty() key: string;
  @ApiProperty() name: string;
  @ApiProperty({ enum: TaskRunStatus }) status: TaskRunStatus;
  @ApiProperty() attempt: number;
  @ApiProperty({ type: Date, nullable: true }) startedAt: Date | null;
  @ApiProperty({ type: Date, nullable: true }) finishedAt: Date | null;
  @ApiProperty({ type: String, nullable: true }) errorMessage: string | null;
  @ApiProperty({ type: String, nullable: true, description: 'The failed task that caused a skip' })
  blockedByKey: string | null;
  @ApiProperty({ type: [String] }) dependsOn: string[];
}

export class ExecutionDto extends ExecutionSummaryDto {
  @ApiProperty() pipelineName: string;
  @ApiProperty({ type: [TaskRunDto] }) tasks: TaskRunDto[];
}

export class QueuedExecutionDto {
  @ApiProperty() id: string;
  @ApiProperty() pipelineId: string;
  @ApiProperty({ enum: ExecutionStatus }) status: ExecutionStatus;
  @ApiProperty() createdAt: Date;
}
