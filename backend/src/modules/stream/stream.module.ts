import { Module } from '@nestjs/common';
import { ChangeListenerService } from './change-listener.service';
import { StreamController } from './stream.controller';

@Module({ controllers: [StreamController], providers: [ChangeListenerService] })
export class StreamModule {}
