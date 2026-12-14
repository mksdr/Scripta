import { z } from 'zod';

export const apiErrorCodeSchema = z.enum([
  'INVALID_REQUEST',
  'INVALID_SLUG',
  'RESERVED_SLUG',
  'NOTE_NOT_FOUND',
  'SLUG_TAKEN',
  'SLUG_UNAVAILABLE',
  'REVISION_CONFLICT',
  'NONCE_REUSED',
  'UNAUTHORIZED',
  'FORBIDDEN',
  'PAYLOAD_TOO_LARGE',
  'RATE_LIMITED',
  'SERVICE_UNAVAILABLE',
  'STORAGE_LIMIT_REACHED',
  'INTERNAL_ERROR',
]);

export type ApiErrorCode = z.infer<typeof apiErrorCodeSchema>;

export const apiErrorResponseSchema = z
  .object({
    error: z
      .object({
        code: apiErrorCodeSchema,
        message: z.string(),
        details: z.record(z.string(), z.unknown()).optional(),
      })
      .strict(),
  })
  .strict();

export type ApiErrorResponse = z.infer<typeof apiErrorResponseSchema>;
