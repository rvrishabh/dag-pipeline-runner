import { Module } from '@nestjs/common';
import { EventsRepository } from './repositories/events.repository';

@Module({ providers: [EventsRepository], exports: [EventsRepository] })
export class EventsModule {}
