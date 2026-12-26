import { Injectable } from '@nestjs/common';
import { EngineRepository } from '../repositories/engine.repository';
import type { TaskSource } from './task-source.interface';

@Injectable()
export class PostgresTaskSource implements TaskSource {
  constructor(private readonly engine: EngineRepository) {}

  claimNext(workerId: string) {
    return this.engine.claimNext(workerId);
  }
}
