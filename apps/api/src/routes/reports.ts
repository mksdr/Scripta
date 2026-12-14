import { Hono } from 'hono';
import { createReportRequestSchema } from '@scripta/protocol';
import type { ApiEnvBindings } from '../env.ts';
import type { SlidingWindowStore } from '../middleware/rate-limit.ts';
import { rateLimitMiddleware } from '../middleware/rate-limit.ts';
import { ApiServiceError } from '../services/errors.ts';
import type { ReportsService } from '../services/reports-service.ts';

export interface ReportsRoutesDeps {
  readonly reportsService: ReportsService;
  readonly rateLimitStore: SlidingWindowStore;
  readonly env?: ApiEnvBindings;
}

export function createReportsRouter(deps: ReportsRoutesDeps): Hono {
  const router = new Hono();

  const reportLimiter = rateLimitMiddleware({
    scope: 'reports:create',
    limit: 5,
    windowMs: 60 * 60 * 1_000,
    store: deps.rateLimitStore,
    workersLimiter: deps.env?.REPORT_LIMITER,
  });

  router.post('/', reportLimiter, async (c) => {
    const contentType = c.req.header('content-type') ?? '';
    if (!contentType.toLowerCase().includes('application/json')) {
      throw new ApiServiceError(400, 'INVALID_REQUEST', 'Content-Type must be application/json.');
    }

    let rawBody: unknown;
    try {
      rawBody = (await c.req.json()) as unknown;
    } catch {
      throw new ApiServiceError(400, 'INVALID_REQUEST', 'Request body must be valid JSON.');
    }

    const parsed = createReportRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new ApiServiceError(
        400,
        'INVALID_REQUEST',
        parsed.error.issues[0]?.message ?? 'Invalid abuse report payload.',
      );
    }

    const created = await deps.reportsService.createReport(parsed.data);
    return c.json(created, 202);
  });

  return router;
}
