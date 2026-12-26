import { Controller, type MessageEvent, Sse } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  endWith,
  ignoreElements,
  interval,
  map,
  merge,
  Observable,
  startWith,
  takeUntil,
} from 'rxjs';
import { ChangeListenerService } from './change-listener.service';

const PING_MS = 15_000;

@ApiTags('Live updates')
@Controller('stream')
export class StreamController {
  constructor(private readonly listener: ChangeListenerService) {}

  /**
   * Says only that something changed; the browser then refetches it. The regular
   * `ping` keeps the connection open and shows the browser that it still works.
   */
  @Sse()
  @ApiOperation({ summary: 'Server-Sent Events: execution.changed and ping' })
  stream(): Observable<MessageEvent> {
    const changes = this.listener.watch();
    const pings = interval(PING_MS).pipe(
      startWith(0),
      map((): MessageEvent => ({ type: 'ping', data: {} })),
      takeUntil(changes.pipe(ignoreElements(), endWith(null))),
    );
    return merge(
      changes.pipe(map((data): MessageEvent => ({ type: 'execution.changed', data }))),
      pings,
    );
  }
}
