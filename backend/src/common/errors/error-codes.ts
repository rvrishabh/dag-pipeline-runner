export const ErrorCode = {
  ValidationFailed: 'VALIDATION_FAILED',
  UnknownDependency: 'UNKNOWN_DEPENDENCY',
  PipelineHasCycle: 'PIPELINE_HAS_CYCLE',
  NotFound: 'NOT_FOUND',
  PipelineNameTaken: 'PIPELINE_NAME_TAKEN',
  BadRequest: 'BAD_REQUEST',
  ServiceUnavailable: 'SERVICE_UNAVAILABLE',
  InternalError: 'INTERNAL_ERROR',
} as const;

export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];
