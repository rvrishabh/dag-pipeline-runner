import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { ApiCreatedResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { idPipe } from '../../common/validation/validation.pipe';
import { CreatePipelineDto, PipelineDto, PipelineListItemDto } from './dto';
import { PipelinesService } from './pipelines.service';

@ApiTags('Pipelines')
@Controller('pipelines')
export class PipelinesController {
  constructor(private readonly pipelines: PipelinesService) {}

  @Post()
  @ApiCreatedResponse({ type: PipelineDto })
  create(@Body() input: CreatePipelineDto) {
    return this.pipelines.create(input);
  }

  @Get()
  @ApiOkResponse({ type: [PipelineListItemDto] })
  findAll() {
    return this.pipelines.findAll();
  }

  @Get(':id')
  @ApiOkResponse({ type: PipelineDto })
  findOne(@Param('id', idPipe('Pipeline')) id: string) {
    return this.pipelines.findOne(id);
  }
}
