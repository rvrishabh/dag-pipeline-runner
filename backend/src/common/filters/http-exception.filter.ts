import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { AppException } from '../errors/app.exception';
import { ErrorCode } from '../errors/error-codes';
import { isDatabaseUnavailable } from '../../prisma/connection';

/** Gives every error the same shape and never leaks internal details. */
@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const reply = host.switchToHttp().getResponse<FastifyReply>();
    // An SSE response has already started, so its status can no longer change.
    if (reply.raw.headersSent) {
      reply.raw.end();
      return;
    }
    const { status, code, message, details } = this.describe(exception);
    void reply.status(status).send({ error: { code, message, ...(details ? { details } : {}) } });
  }

  private describe(exception: unknown): Pick<AppException, 'code' | 'message' | 'details'> & {
    status: number;
  } {
    if (exception instanceof AppException) {
      const { code, message, details } = exception;
      return { status: exception.getStatus(), code, message, details };
    }
    const status = clientErrorStatus(exception);
    if (status !== undefined) {
      const code = status === 404 ? ErrorCode.NotFound : ErrorCode.BadRequest;
      return { status, code, message: (exception as Error).message };
    }
    if (isDatabaseUnavailable(exception)) {
      this.logger.error(`Database unavailable: ${(exception as Error).message.trim()}`);
      return this.describe(AppException.databaseUnavailable());
    }
    this.logger.error(exception instanceof Error ? exception.stack : exception);
    return { status: 500, code: ErrorCode.InternalError, message: 'Something went wrong' };
  }
}

/** Covers Nest errors and Fastify ones, such as malformed JSON. */
function clientErrorStatus(exception: unknown): number | undefined {
  const status =
    exception instanceof HttpException
      ? exception.getStatus()
      : (exception as { statusCode?: unknown } | null)?.statusCode;
  return typeof status === 'number' && status >= 400 && status < 500 ? status : undefined;
}
