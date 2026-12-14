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
  type Bucket = {
    timestamps: number[];
    expiresAt: number;
    timer: ReturnType<typeof setTimeout>;
  };
  const buckets = new Map<string, Bucket>();
  let nextSweep = 0;

  function remove(key: string, bucket: Bucket) {
    clearTimeout(bucket.timer);
    buckets.delete(key);
  }

  return {
    checkAndRecord(key, limit, windowMs, nowMs = Date.now()) {
      // Worker timers may be cancelled when the request ends.
      if (nowMs >= nextSweep) {
        for (const [id, bucket] of buckets) {
          if (bucket.expiresAt <= nowMs) remove(id, bucket);
        }
        nextSweep = nowMs + 60_000;
      }

      const cutoff = nowMs - windowMs;
      const previous = buckets.get(key);
      const existing = previous?.timestamps ?? [];
      const active = existing.filter((ts) => ts > cutoff);

      if (active.length >= limit) {
        const oldest = active[0] ?? nowMs;
        const retryAfterMs = Math.max(1_000, oldest + windowMs - nowMs);
        if (previous) previous.timestamps = active;
        return {
          allowed: false,
          retryAfterSeconds: Math.ceil(retryAfterMs / 1_000),
        };
      }

      active.push(nowMs);
      // Only accepted requests extend the lifetime of a bucket.
      if (previous) clearTimeout(previous.timer);
      const timer = setTimeout(() => {
        if (buckets.get(key)?.timer === timer) buckets.delete(key);
      }, windowMs);
      if (typeof timer === 'object') timer.unref();
      buckets.set(key, { timestamps: active, expiresAt: nowMs + windowMs, timer });

      // Bound memory growth under IP-spray attacks
      if (buckets.size > maxKeys) {
        const first = buckets.entries().next().value;
        if (first) {
          remove(...first);
        }
      }

      return { allowed: true, retryAfterSeconds: 0 };
    },
    clear() {
      for (const bucket of buckets.values()) clearTimeout(bucket.timer);
      buckets.clear();
      nextSweep = 0;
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

// A suspended isolate may retain buckets until its next request. Keep raw IPs
// out of those buckets, using a key that lives only for this isolate.
let memoryKey: Promise<CryptoKey> | undefined;

async function memoryBucketId(scopedKey: string): Promise<string> {
  memoryKey ??= crypto.subtle.importKey(
    'raw',
    crypto.getRandomValues(new Uint8Array(32)),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const digest = await crypto.subtle.sign(
    'HMAC',
    await memoryKey,
    new TextEncoder().encode(scopedKey),
  );
  return btoa(String.fromCharCode(...new Uint8Array(digest)));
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
    const windowResult = options.store.checkAndRecord(
      await memoryBucketId(scopedKey),
      options.limit,
      options.windowMs,
    );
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
