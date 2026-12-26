import { Injectable, OnApplicationShutdown, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaPg } from '@prisma/adapter-pg';
import type { Env } from '../config/env.validation';
import { Prisma, PrismaClient } from '../generated/prisma/client';
import { connectionOptions } from './connection';

/** A database client inside an open transaction. */
export type Tx = Prisma.TransactionClient;

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnApplicationShutdown {
  constructor(config: ConfigService<Env, true>) {
    super({
      adapter: new PrismaPg(connectionOptions(config.get('DATABASE_URL', { infer: true }))),
      transactionOptions: { maxWait: 5_000, timeout: 10_000 },
    });
  }

  async onModuleInit() {
    await this.$connect();
  }

  // The last shutdown step, so other providers can still save while stopping.
  async onApplicationShutdown() {
    await this.$disconnect();
  }
}
