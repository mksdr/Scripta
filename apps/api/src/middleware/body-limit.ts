import type { MiddlewareHandler } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { MAX_REQUEST_BODY_BYTES } from '@scripta/protocol';

/**
 * Enforces strict request body size limit before JSON parsing using Hono's streaming bodyLimit.
 * Safely handles both declared Content-Length and chunked transfer encodings without tee deadlocks.
 */
export function bodyLimitMiddleware(maxBytes: number = MAX_REQUEST_BODY_BYTES): MiddlewareHandler {
  return bodyLimit({
    maxSize: maxBytes,
    onError: (c) =>
      c.json(
        {
          error: {
            code: 'PAYLOAD_TOO_LARGE',
            message: `Request body exceeds maximum allowed size of ${maxBytes} bytes.`,
          },
        },
        413,
      ),
  });
}
