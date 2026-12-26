import { Module } from '@nestjs/common';
import { EventsModule } from '../events/events.module';
import { PipelinesModule } from '../pipelines/pipelines.module';
import { ExecutionsController } from './executions.controller';
import { ExecutionsService } from './executions.service';
import { ExecutionsRepository } from './repositories/executions.repository';

@Module({
  imports: [EventsModule, PipelinesModule],
  controllers: [ExecutionsController],
  providers: [ExecutionsService, ExecutionsRepository],
})
export class ExecutionsModule {}
