import { Hono } from 'hono';
import type { ApiErrorResponse } from '@scripta/protocol';
import type { PublicEncryptionKeyring } from './crypto/public-keyring.ts';
import type { ScriptaDb } from './db/client.ts';
import type { ApiEnvBindings, RuntimeConfig } from './env.ts';
import { bodyLimitMiddleware } from './middleware/body-limit.ts';
import { strictCorsMiddleware } from './middleware/cors.ts';
import { createMemoryRateLimitStore, type SlidingWindowStore } from './middleware/rate-limit.ts';
import { safeLoggerMiddleware, type OperationalLogSink } from './middleware/safe-logger.ts';
import { securityHeadersMiddleware } from './middleware/security-headers.ts';
import { createHealthRouter } from './routes/health.ts';
import { createNotesRouter } from './routes/notes.ts';
import { createReportsRouter } from './routes/reports.ts';
import { ApiServiceError } from './services/errors.ts';
import { NotesService } from './services/notes-service.ts';
import { ReportsService } from './services/reports-service.ts';

export interface CreateAppOptions {
  readonly db: ScriptaDb;
  readonly keyring: PublicEncryptionKeyring;
  readonly config: RuntimeConfig;
  readonly env?: ApiEnvBindings;
  readonly rateLimitStore?: SlidingWindowStore;
  readonly logSink?: OperationalLogSink;
  readonly now?: () => Date;
}

export function createApp(options: CreateAppOptions): {
  app: Hono;
  notesService: NotesService;
  reportsService: ReportsService;
} {
  const app = new Hono();
  const rateLimitStore = options.rateLimitStore ?? createMemoryRateLimitStore();
  const isProduction = options.config.environment === 'production';

  app.use('*', securityHeadersMiddleware(isProduction));
  app.use('/api/*', safeLoggerMiddleware(options.logSink));
  app.use('/api/*', strictCorsMiddleware(options.config.allowedOrigin));
  app.use('/api/*', bodyLimitMiddleware());

  const notesService = new NotesService({
    db: options.db,
    keyring: options.keyring,
    config: options.config,
    now: options.now,
  });
  const reportsService = new ReportsService(options.db, options.now);

  app.route('/api/v1/health', createHealthRouter(options.db, options.config));
  app.route(
    '/api/v1/notes',
    createNotesRouter({
      notesService,
      config: options.config,
      rateLimitStore,
      env: options.env,
    }),
  );
  app.route(
    '/api/v1/reports',
    createReportsRouter({
      reportsService,
      rateLimitStore,
      env: options.env,
    }),
  );

  app.all('/api/*', (c) => {
    const body: ApiErrorResponse = {
      error: {
        code: 'NOTE_NOT_FOUND',
        message: 'API endpoint not found.',
      },
    };
    return c.json(body, 404);
  });

  // Delegate non-API routes to Cloudflare Workers Static Assets when bound
  app.all('*', async (c) => {
    if (options.env?.ASSETS) {
      return options.env.ASSETS.fetch(c.req.raw);
    }
    return c.json(
      {
        error: {
          code: 'NOTE_NOT_FOUND',
          message: 'Resource not found.',
        },
      },
      404,
    );
  });

  // Never leak stack traces, SQL errors, or internal state in HTTP error responses
  app.onError((err, c) => {
    if (err instanceof ApiServiceError) {
      const body: ApiErrorResponse = {
        error: {
          code: err.code,
          message: err.message,
        },
      };
      return c.json(body, err.status);
    }

    const body: ApiErrorResponse = {
      error: {
        code: 'INTERNAL_ERROR',
        message: 'An unexpected internal error occurred.',
      },
    };
    return c.json(body, 500);
  });

  return { app, notesService, reportsService };
}
