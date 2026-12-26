import { Module } from '@nestjs/common';
import { AppConfigModule } from './config/config.module';
import { EngineModule } from './modules/engine/engine.module';
import { PrismaModule } from './prisma/prisma.module';

@Module({ imports: [AppConfigModule, PrismaModule, EngineModule] })
export class WorkerModule {}
