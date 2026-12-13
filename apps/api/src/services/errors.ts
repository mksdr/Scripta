import type { ApiErrorCode } from '@scripta/protocol';
import type { ContentfulStatusCode } from 'hono/utils/http-status';

export class ApiServiceError extends Error {
  public readonly status: ContentfulStatusCode;
  public readonly code: ApiErrorCode;

  constructor(status: ContentfulStatusCode, code: ApiErrorCode, message: string) {
    super(message);
    this.name = 'ApiServiceError';
    this.status = status;
    this.code = code;
  }
}
