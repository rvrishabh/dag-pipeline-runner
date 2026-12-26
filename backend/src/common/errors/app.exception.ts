import { HttpException, HttpStatus } from '@nestjs/common';
import { ErrorCode } from './error-codes';

export class AppException extends HttpException {
  constructor(
    status: HttpStatus,
    readonly code: ErrorCode,
    message: string,
    readonly details?: unknown,
  ) {
    super(message, status);
  }

  static notFound(what: string) {
    return new AppException(HttpStatus.NOT_FOUND, ErrorCode.NotFound, `${what} not found`);
  }

  static databaseUnavailable() {
    return new AppException(
      HttpStatus.SERVICE_UNAVAILABLE,
      ErrorCode.ServiceUnavailable,
      "The database isn't answering. Try again in a moment.",
    );
  }

  static validation(fields: FieldError[]) {
    const message = fields[0]?.message ?? 'The request is not valid';
    return new AppException(HttpStatus.BAD_REQUEST, ErrorCode.ValidationFailed, message, {
      fields,
    });
  }
}

export interface FieldError {
  /** Path to the value, for example `tasks.0.name`. */
  field: string;
  message: string;
}
