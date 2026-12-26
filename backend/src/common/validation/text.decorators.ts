import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsString, Length, registerDecorator } from 'class-validator';

/** Postgres cannot store NUL characters or unpaired surrogates. */
function IsStorableText(): PropertyDecorator {
  return (target, propertyName) =>
    registerDecorator({
      name: 'isStorableText',
      target: target.constructor,
      propertyName: propertyName as string,
      validator: {
        validate: (value) =>
          typeof value !== 'string' || (value.isWellFormed() && !value.includes('\0')),
        defaultMessage: (args) => `${args?.property} contains characters that can't be stored`,
      },
    });
}

/** Trimmed text with a length limit. */
export function Text(min: number, max: number) {
  return applyDecorators(
    Transform(({ value }: { value: unknown }) =>
      typeof value === 'string' ? value.trim() : value,
    ),
    IsString(),
    Length(min, max),
    IsStorableText(),
  );
}
