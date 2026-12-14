import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Hono } from 'hono';
import { createMemoryRateLimitStore, rateLimitMiddleware } from '../src/middleware/rate-limit.ts';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

it('groups requests by client without storing raw addresses', async () => {
  const store = createMemoryRateLimitStore();
  const record = vi.spyOn(store, 'checkAndRecord');
  const app = new Hono();
  app.get('/', rateLimitMiddleware({ scope: 'read', limit: 1, windowMs: 60000, store }), (c) =>
    c.text('ok'),
  );
  const request = (ip: string) => app.request('/', { headers: { 'cf-connecting-ip': ip } });
  expect((await request('192.0.2.1')).status).toBe(200);
  expect((await request('192.0.2.1')).status).toBe(429);
  expect((await request('192.0.2.2')).status).toBe(200);
  expect(record.mock.calls[0]?.[0]).not.toContain('192.0.2.1');
  store.clear();
});

it('expires idle clients without evicting active clients or extending denied requests', () => {
  const store = createMemoryRateLimitStore(2);
  store.checkAndRecord('active', 1, 3_600_000);
  store.checkAndRecord('idle', 1, 60_000);
  vi.advanceTimersByTime(59_000);
  expect(store.checkAndRecord('idle', 1, 60_000).retryAfterSeconds).toBe(1);
  vi.advanceTimersByTime(1_000);
  expect(vi.getTimerCount()).toBe(1);
  store.checkAndRecord('new', 1, 60_000);
  expect(store.checkAndRecord('active', 1, 3_600_000).allowed).toBe(false);
  vi.advanceTimersByTime(3_540_000);
  expect(vi.getTimerCount()).toBe(0);
});

it('renews on accepted requests and cancels timers on eviction and clear', () => {
  const store = createMemoryRateLimitStore(1);
  store.checkAndRecord('a', 2, 1000);
  vi.advanceTimersByTime(500);
  store.checkAndRecord('a', 2, 1000);
  vi.advanceTimersByTime(500);
  expect(vi.getTimerCount()).toBe(1);
  store.checkAndRecord('b', 1, 1000);
  expect(vi.getTimerCount()).toBe(1);
  store.clear();
  expect(vi.getTimerCount()).toBe(0);
});

it('sweeps expired buckets if the runtime cancelled request timers', () => {
  const store = createMemoryRateLimitStore(2);
  store.checkAndRecord('active', 1, 3_600_000);
  store.checkAndRecord('idle', 1, 60_000);
  vi.clearAllTimers();
  vi.advanceTimersByTime(60_000);
  store.checkAndRecord('new', 1, 60_000);
  expect(store.checkAndRecord('active', 1, 3_600_000).allowed).toBe(false);
});
