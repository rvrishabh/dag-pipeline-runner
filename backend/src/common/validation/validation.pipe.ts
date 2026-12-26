import { ParseUUIDPipe, ValidationPipe } from '@nestjs/common';
import type { ValidationError } from 'class-validator';
import { AppException, FieldError } from '../errors/app.exception';

export const appValidationPipe = () =>
  new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
    exceptionFactory: (errors) => AppException.validation(flatten(errors)),
  });

/** An id that isn't a UUID can't belong to anything, so it is simply not found. */
export const idPipe = (what: string) =>
  new ParseUUIDPipe({ exceptionFactory: () => AppException.notFound(what) });

function flatten(errors: ValidationError[], parent = ''): FieldError[] {
  return errors.flatMap((error) => {
    const field = parent ? `${parent}.${error.property}` : error.property;
    const own = Object.values(error.constraints ?? {}).map((message) => ({ field, message }));
    return [...own, ...flatten(error.children ?? [], field)];
  });
}
