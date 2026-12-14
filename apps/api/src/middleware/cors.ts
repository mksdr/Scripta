import type { MiddlewareHandler } from 'hono';

const ALLOWED_METHODS = 'GET, POST, PUT, PATCH, DELETE, OPTIONS';
const ALLOWED_HEADERS = 'Content-Type, Authorization';

/**
 * Strict same-origin-first CORS middleware.
 * Never returns wildcard '*' and never allows credentials/cookies.
 * Only echoes Access-Control-Allow-Origin when ALLOWED_ORIGIN is configured and matches exactly.
 */
export function strictCorsMiddleware(allowedOrigin: string | null): MiddlewareHandler {
  return async (c, next) => {
    const requestOrigin = c.req.header('origin');
    const urlOrigin = new URL(c.req.url).origin;

    const isAllowedCrossOrigin =
      Boolean(requestOrigin) &&
      (requestOrigin === urlOrigin || (allowedOrigin !== null && requestOrigin === allowedOrigin));

    if (c.req.method === 'OPTIONS') {
      if (requestOrigin && !isAllowedCrossOrigin) {
        return c.json(
          {
            error: {
              code: 'FORBIDDEN',
              message: 'Cross-origin request denied by CORS policy.',
            },
          },
          403,
        );
      }

      const headers = new Headers();
      if (requestOrigin && isAllowedCrossOrigin) {
        headers.set('Access-Control-Allow-Origin', requestOrigin);
        headers.set('Vary', 'Origin');
      }
      headers.set('Access-Control-Allow-Methods', ALLOWED_METHODS);
      headers.set('Access-Control-Allow-Headers', ALLOWED_HEADERS);
      headers.set('Access-Control-Max-Age', '600');
      return new Response(null, { status: 204, headers });
    }

    if (requestOrigin && !isAllowedCrossOrigin) {
      return c.json(
        {
          error: {
            code: 'FORBIDDEN',
            message: 'Cross-origin request denied by CORS policy.',
          },
        },
        403,
      );
    }

    await next();

    if (requestOrigin && isAllowedCrossOrigin) {
      c.res.headers.set('Access-Control-Allow-Origin', requestOrigin);
      c.res.headers.append('Vary', 'Origin');
    }
    return;
  };
}
