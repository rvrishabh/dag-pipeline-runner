import { Controller, Get, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';
import { ApiAcceptedResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { idPipe } from '../../common/validation/validation.pipe';
import { ExecutionSummaryDto } from '../pipelines/dto';
import { EventDto, ExecutionDto, QueuedExecutionDto } from './dto';
import { ExecutionsService } from './executions.service';

@ApiTags('Executions')
@Controller()
export class ExecutionsController {
  constructor(private readonly executions: ExecutionsService) {}

  @Post('pipelines/:id/executions')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiAcceptedResponse({ type: QueuedExecutionDto })
  queue(@Param('id', idPipe('Pipeline')) pipelineId: string) {
    return this.executions.queue(pipelineId);
  }

  @Get('pipelines/:id/executions')
  @ApiOkResponse({ type: [ExecutionSummaryDto] })
  findByPipeline(@Param('id', idPipe('Pipeline')) pipelineId: string) {
    return this.executions.findByPipeline(pipelineId);
  }

  @Get('executions/:id')
  @ApiOkResponse({ type: ExecutionDto })
  findOne(@Param('id', idPipe('Execution')) id: string) {
    return this.executions.findOne(id);
  }

  @Get('executions/:id/events')
  @ApiOkResponse({ type: [EventDto] })
  findEvents(@Param('id', idPipe('Execution')) id: string) {
    return this.executions.findEvents(id);
  }
}
