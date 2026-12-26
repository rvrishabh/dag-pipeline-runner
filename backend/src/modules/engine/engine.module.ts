import { Module } from '@nestjs/common';
import { EventsModule } from '../events/events.module';
import { DEFAULT_ENGINE_OPTIONS, ENGINE_OPTIONS } from './engine.constants';
import { PostgresTaskSource } from './queue/postgres-task-source';
import { TASK_SOURCE } from './queue/task-source.interface';
import { EngineRepository } from './repositories/engine.repository';
import { SimulatedTaskRunner } from './runners/simulated-task.runner';
import { TASK_RUNNER } from './runners/task-runner.interface';
import { RecoveryService } from './services/recovery.service';
import { WorkerLoopService } from './services/worker-loop.service';

@Module({
  imports: [EventsModule],
  providers: [
    EngineRepository,
    RecoveryService,
    WorkerLoopService,
    { provide: ENGINE_OPTIONS, useValue: DEFAULT_ENGINE_OPTIONS },
    { provide: TASK_SOURCE, useClass: PostgresTaskSource },
    { provide: TASK_RUNNER, useClass: SimulatedTaskRunner },
  ],
})
export class EngineModule {}
