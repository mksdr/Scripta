import type { MiddlewareHandler } from 'hono';
import type { WorkersRateLimiter } from '../env.ts';

export interface SlidingWindowStore {
  checkAndRecord(
    key: string,
    limit: number,
    windowMs: number,
    nowMs?: number,
  ): {
    allowed: boolean;
    retryAfterSeconds: number;
  };
  clear(): void;
}

/**
 * Ephemeral in-memory sliding-window rate limiter.
 * Never persists IP addresses to storage and periodically prunes expired entries.
 * In Cloudflare Workers production, combines with native Workers Rate Limiting bindings.
 */
export function createMemoryRateLimitStore(maxKeys = 10_000): SlidingWindowStore {
  const buckets = new Map<string, number[]>();

  return {
    checkAndRecord(key, limit, windowMs, nowMs = Date.now()) {
      const cutoff = nowMs - windowMs;
      const existing = buckets.get(key) ?? [];
      const active = existing.filter((ts) => ts > cutoff);

      if (active.length >= limit) {
        const oldest = active[0] ?? nowMs;
        const retryAfterMs = Math.max(1_000, oldest + windowMs - nowMs);
        buckets.set(key, active);
        return {
          allowed: false,
          retryAfterSeconds: Math.ceil(retryAfterMs / 1_000),
        };
      }

      active.push(nowMs);
      buckets.set(key, active);

      // Bound memory growth under IP-spray attacks
      if (buckets.size > maxKeys) {
        const firstKey = buckets.keys().next().value;
        if (firstKey !== undefined) {
          buckets.delete(firstKey);
        }
      }

      return { allowed: true, retryAfterSeconds: 0 };
    },
    clear() {
      buckets.clear();
    },
  };
}

export function extractEphemeralClientKey(req: Request): string {
  // Prefer Cloudflare's trusted CF-Connecting-IP header; fall back to X-Forwarded-For first hop in local dev.
  const cfIp = req.headers.get('cf-connecting-ip')?.trim();
  if (cfIp) return cfIp;

  const forwarded = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  if (forwarded) return forwarded;

  return 'local-client';
}

export interface RateLimitOptions {
  readonly scope: string;
  readonly limit: number;
  readonly windowMs: number;
  readonly store: SlidingWindowStore;
  readonly workersLimiter?: WorkersRateLimiter;
}

export function rateLimitMiddleware(options: RateLimitOptions): MiddlewareHandler {
  return async (c, next) => {
    const clientKey = extractEphemeralClientKey(c.req.raw);
    const scopedKey = `${options.scope}:${clientKey}`;

    // 1. Check Cloudflare native Workers Rate Limiting binding if configured
    if (options.workersLimiter) {
      const cfResult = await options.workersLimiter.limit({ key: scopedKey });
      if (!cfResult.success) {
        c.header('Retry-After', '60');
        return c.json(
          {
            error: {
              code: 'RATE_LIMITED',
              message: 'Too many requests. Please try again later.',
            },
          },
          429,
        );
      }
    }

    // 2. Enforce exact sliding-window quota (e.g., 10 notes/hour/IP)
    const windowResult = options.store.checkAndRecord(scopedKey, options.limit, options.windowMs);
    if (!windowResult.allowed) {
      c.header('Retry-After', String(windowResult.retryAfterSeconds));
      return c.json(
        {
          error: {
            code: 'RATE_LIMITED',
            message: 'Rate limit exceeded. Please wait before trying again.',
          },
        },
        429,
      );
    }

    return await next();
  };
}
