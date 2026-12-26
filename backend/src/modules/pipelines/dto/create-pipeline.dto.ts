import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDefined,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { Text } from '../../../common/validation/text.decorators';
import { TASK_OUTCOMES, type TaskConfig } from '../task-config';

export class TaskConfigDto implements TaskConfig {
  @ApiProperty({ example: 3000, minimum: 0, maximum: 300_000 })
  @IsInt()
  @Min(0)
  @Max(300_000)
  durationMs: number;

  @ApiProperty({ enum: TASK_OUTCOMES })
  @IsIn(TASK_OUTCOMES)
  outcome: TaskConfig['outcome'];

  @ApiPropertyOptional({ description: 'Required when outcome is "fail"', example: 'Out of memory' })
  @ValidateIf((config: TaskConfigDto) => config.outcome === 'fail' || config.errorMessage != null)
  @Text(1, 500)
  errorMessage?: string;
}

export class CreateTaskDto {
  @ApiProperty({ example: 'align' })
  @IsString()
  @MaxLength(50)
  @Matches(/^[a-z0-9]+(-[a-z0-9]+)*$/, {
    message: 'key must use lowercase letters, digits and single hyphens',
  })
  key: string;

  @ApiProperty({ example: 'Align' })
  @Text(1, 100)
  name: string;

  @ApiProperty()
  @IsDefined()
  @ValidateNested()
  @Type(() => TaskConfigDto)
  config: TaskConfigDto;

  @ApiProperty({ type: [String], example: ['trim'] })
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  dependsOn: string[];
}

export class CreatePipelineDto {
  @ApiProperty({ example: 'RNA-Seq analysis' })
  @Text(1, 100)
  name: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Text(0, 500)
  description?: string | null;

  @ApiProperty({ type: [CreateTaskDto] })
  @IsArray()
  @ArrayMinSize(1, { message: 'A pipeline needs at least one task' })
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => CreateTaskDto)
  tasks: CreateTaskDto[];
}
