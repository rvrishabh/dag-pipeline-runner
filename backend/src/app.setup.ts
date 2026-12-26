import { FastifyAdapter, NestFastifyApplication } from '@nestjs/platform-fastify';
import { HttpExceptionFilter } from './common/filters/http-exception.filter';
import { appValidationPipe } from './common/validation/validation.pipe';

/** Open live-update connections would otherwise block shutdown forever. */
export const createHttpAdapter = () => new FastifyAdapter({ forceCloseConnections: true });

/** Shared by the real API and the API tests, so both behave the same. */
export function configureApp(app: NestFastifyApplication) {
  app.setGlobalPrefix('api/v1');
  app.useGlobalPipes(appValidationPipe());
  app.useGlobalFilters(new HttpExceptionFilter());
  app.enableShutdownHooks();
}
