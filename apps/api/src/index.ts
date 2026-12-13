import { createApp } from './app.ts';
import { parsePublicKeyring } from './crypto/public-keyring.ts';
import { createNeonDb } from './db/client.ts';
import { parseRuntimeConfig, type ApiEnvBindings } from './env.ts';
import { createMemoryRateLimitStore } from './middleware/rate-limit.ts';
import { runScheduledCleanup } from './scheduled.ts';

const isolateRateLimitStore = createMemoryRateLimitStore();

export default {
  async fetch(request: Request, env: ApiEnvBindings, ctx: ExecutionContext): Promise<Response> {
    const config = parseRuntimeConfig(env);
    const db = createNeonDb(env.DATABASE_URL ?? '');
    const keyring = parsePublicKeyring(
      env.PUBLIC_ENCRYPTION_KEYS,
      env.PUBLIC_ENCRYPTION_ACTIVE_KEY_VERSION,
    );

    const { app } = createApp({
      db,
      keyring,
      config,
      env,
      rateLimitStore: isolateRateLimitStore,
    });

    return app.fetch(request, env, ctx);
  },

  async scheduled(
    _controller: ScheduledController,
    env: ApiEnvBindings,
    ctx: ExecutionContext,
  ): Promise<void> {
    ctx.waitUntil(
      runScheduledCleanup(env).catch(() => {
        // Error swallowed at top level only after logging non-sensitive failure marker
        console.error('Scheduled expired-note cleanup failed.');
      }),
    );
  },
};
