import { Module } from '@nestjs/common';
import { AppConfigModule } from './config/config.module';
import { HealthModule } from './modules/health/health.module';
import { PipelinesModule } from './modules/pipelines/pipelines.module';
import { PrismaModule } from './prisma/prisma.module';

@Module({
  imports: [AppConfigModule, PrismaModule, PipelinesModule, HealthModule],
})
export class AppModule {}
