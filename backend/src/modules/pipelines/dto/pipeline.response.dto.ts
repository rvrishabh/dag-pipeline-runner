import { ApiProperty } from '@nestjs/swagger';
import { ExecutionStatus } from '../../../generated/prisma/enums';
import { CreateTaskDto } from './create-pipeline.dto';

export class ExecutionSummaryDto {
  @ApiProperty() id: string;
  @ApiProperty() pipelineId: string;
  @ApiProperty({ enum: ExecutionStatus }) status: ExecutionStatus;
  @ApiProperty() createdAt: Date;
  @ApiProperty({ type: Date, nullable: true }) startedAt: Date | null;
  @ApiProperty({ type: Date, nullable: true }) finishedAt: Date | null;
}

export class PipelineListItemDto {
  @ApiProperty() id: string;
  @ApiProperty() name: string;
  @ApiProperty({ type: String, nullable: true }) description: string | null;
  @ApiProperty() taskCount: number;
  @ApiProperty() createdAt: Date;
  @ApiProperty({ type: ExecutionSummaryDto, nullable: true })
  latestExecution: ExecutionSummaryDto | null;
}

export class PipelineDto {
  @ApiProperty() id: string;
  @ApiProperty() name: string;
  @ApiProperty({ type: String, nullable: true }) description: string | null;
  @ApiProperty() createdAt: Date;
  @ApiProperty({ type: [CreateTaskDto] }) tasks: CreateTaskDto[];
}
