import { Module } from '@nestjs/common';
import { AppConfigModule } from './config/config.module';
import { ExecutionsModule } from './modules/executions/executions.module';
import { HealthModule } from './modules/health/health.module';
import { PipelinesModule } from './modules/pipelines/pipelines.module';
import { StreamModule } from './modules/stream/stream.module';
import { PrismaModule } from './prisma/prisma.module';

@Module({
  imports: [
    AppConfigModule,
    PrismaModule,
    PipelinesModule,
    ExecutionsModule,
    StreamModule,
    HealthModule,
  ],
})
export class AppModule {}
