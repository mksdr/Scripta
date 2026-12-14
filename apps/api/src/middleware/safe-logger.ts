import type { MiddlewareHandler } from 'hono';

export interface SafeOperationalLogEntry {
  readonly timestamp: string;
  readonly method: string;
  readonly route: string;
  readonly status: number;
  readonly durationMs: number;
  readonly errorCode?: string;
}

export type OperationalLogSink = (entry: SafeOperationalLogEntry) => void;

/**
 * Privacy-preserving operational logger.
 * Explicitly NEVER logs:
 * - Note plaintext, ciphertext, titles, or slugs containing user data
 * - Passwords, decryption keys, management tokens, or Authorization headers
 * - Request/response bodies or raw client IP addresses
 */
export function sanitizeRouteForLog(pathname: string): string {
  if (pathname === '/api/v1/health') return '/api/v1/health';
  if (pathname === '/api/v1/reports') return '/api/v1/reports';
  if (pathname === '/api/v1/notes') return '/api/v1/notes';
  if (/^\/api\/v1\/notes\/[^/]+\/settings$/.test(pathname)) {
    return '/api/v1/notes/:slug/settings';
  }
  if (/^\/api\/v1\/notes\/[^/]+\/token\/rotate$/.test(pathname)) {
    return '/api/v1/notes/:slug/token/rotate';
  }
  if (/^\/api\/v1\/notes\/[^/]+$/.test(pathname)) {
    return '/api/v1/notes/:slug';
  }
  return '/api/v1/*';
}

export function safeLoggerMiddleware(sink?: OperationalLogSink): MiddlewareHandler {
  return async (c, next) => {
    const start = Date.now();
    await next();
    const durationMs = Date.now() - start;
    const url = new URL(c.req.url);

    if (!url.pathname.startsWith('/api/')) {
      return;
    }

    const entry: SafeOperationalLogEntry = {
      timestamp: new Date().toISOString(),
      method: c.req.method,
      route: sanitizeRouteForLog(url.pathname),
      status: c.res.status,
      durationMs,
    };

    if (sink) {
      sink(entry);
    }
  };
}
