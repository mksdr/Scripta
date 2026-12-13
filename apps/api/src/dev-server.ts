import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { createApp } from './app.ts';
import { parsePublicKeyring } from './crypto/public-keyring.ts';
import { createNeonDb, type ScriptaDb } from './db/client.ts';
import { createMigratedPgliteDb } from './db/pglite.ts';
import { parseRuntimeConfig, type ApiEnvBindings } from './env.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm',
};

function createLocalStaticAssetsFetcher(staticDir: string): Fetcher {
  const resolvedRoot = path.resolve(__dirname, '..', staticDir);

  return {
    async fetch(input: RequestInfo | URL): Promise<Response> {
      const req = input instanceof Request ? input : new Request(input);
      const url = new URL(req.url);
      let reqPath = decodeURIComponent(url.pathname);
      if (reqPath === '/') {
        reqPath = '/index.html';
      }

      const candidate = path.resolve(resolvedRoot, `.${reqPath}`);
      if (!candidate.startsWith(resolvedRoot)) {
        return new Response('Forbidden', { status: 403 });
      }

      let filePath = candidate;
      let isHtmlFallback = false;

      try {
        const info = await stat(filePath);
        if (!info.isFile()) {
          filePath = path.join(resolvedRoot, 'index.html');
          isHtmlFallback = true;
        }
      } catch {
        filePath = path.join(resolvedRoot, 'index.html');
        isHtmlFallback = true;
      }

      try {
        const bytes = await readFile(filePath);
        const ext = path.extname(filePath).toLowerCase();
        const contentType = MIME_TYPES[ext] ?? 'application/octet-stream';
        const headers = new Headers({
          'Content-Type': contentType,
        });
        if (isHtmlFallback || ext === '.html') {
          headers.set('Cache-Control', 'no-store, max-age=0');
        } else if (url.pathname.startsWith('/assets/')) {
          headers.set('Cache-Control', 'public, max-age=31536000, immutable');
        }
        return new Response(bytes, { status: 200, headers });
      } catch {
        return new Response('Not Found', { status: 404 });
      }
    },
  } as unknown as Fetcher;
}

export interface StartLocalServerOptions {
  readonly port?: number;
  readonly serveStaticDir?: string;
  readonly envOverrides?: Partial<ApiEnvBindings>;
  readonly silent?: boolean;
}

export interface LocalServerHandle {
  readonly port: number;
  close(): Promise<void>;
}

export async function startLocalServer(
  options: StartLocalServerOptions = {},
): Promise<LocalServerHandle> {
  const env: ApiEnvBindings = {
    ENVIRONMENT: process.env.ENVIRONMENT ?? 'development',
    DATABASE_URL: process.env.DATABASE_URL,
    PUBLIC_ENCRYPTION_KEYS:
      process.env.PUBLIC_ENCRYPTION_KEYS ?? '1:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    PUBLIC_ENCRYPTION_ACTIVE_KEY_VERSION: process.env.PUBLIC_ENCRYPTION_ACTIVE_KEY_VERSION ?? '1',
    ALLOWED_ORIGIN: process.env.ALLOWED_ORIGIN,
    EMERGENCY_READ_ONLY: process.env.EMERGENCY_READ_ONLY ?? 'false',
    MAX_TOTAL_ACTIVE_NOTES: process.env.MAX_TOTAL_ACTIVE_NOTES,
    MAX_TOTAL_STORAGE_BYTES: process.env.MAX_TOTAL_STORAGE_BYTES,
    SLUG_TOMBSTONE_DAYS: process.env.SLUG_TOMBSTONE_DAYS,
    RATE_LIMIT_NOTE_CREATE_MAX: process.env.RATE_LIMIT_NOTE_CREATE_MAX,
    ...options.envOverrides,
  };

  const staticDir = options.serveStaticDir ?? process.env.SERVE_STATIC_DIR;
  if (staticDir) {
    env.ASSETS = createLocalStaticAssetsFetcher(staticDir);
  }

  let db: ScriptaDb;
  let closeDb: (() => Promise<void>) | undefined;

  if (env.DATABASE_URL && env.DATABASE_URL.trim().length > 0) {
    db = createNeonDb(env.DATABASE_URL);
    if (!options.silent) {
      console.log('[scripta-api] Connected to Neon PostgreSQL via DATABASE_URL.');
    }
  } else {
    const pgliteCtx = await createMigratedPgliteDb();
    db = pgliteCtx.db;
    closeDb = pgliteCtx.close;
    if (!options.silent) {
      console.log('[scripta-api] Started embedded PGlite PostgreSQL with Drizzle migrations.');
    }
  }

  const config = parseRuntimeConfig(env);
  const keyring = parsePublicKeyring(
    env.PUBLIC_ENCRYPTION_KEYS,
    env.PUBLIC_ENCRYPTION_ACTIVE_KEY_VERSION,
  );

  const { app } = createApp({ db, keyring, config, env });
  const port = options.port ?? Number.parseInt(process.env.API_PORT ?? '8787', 10);

  const server = serve({
    fetch: app.fetch,
    port,
    hostname: '127.0.0.1',
  });

  await new Promise<void>((resolve) => {
    if (server.listening) {
      resolve();
      return;
    }
    server.once('listening', () => resolve());
  });

  if (!options.silent) {
    console.log(`[scripta-api] Listening on http://127.0.0.1:${port}`);
  }

  return {
    port,
    async close() {
      if ('closeAllConnections' in server && typeof server.closeAllConnections === 'function') {
        server.closeAllConnections();
      }
      await new Promise<void>((resolve) => server.close(() => resolve()));
      if (closeDb) {
        await closeDb();
      }
    },
  };
}

const isDirectEntry =
  process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectEntry) {
  void startLocalServer().then((handle) => {
    const shutdown = async () => {
      await handle.close();
      process.exit(0);
    };
    process.on('SIGINT', () => void shutdown());
    process.on('SIGTERM', () => void shutdown());
  });
}
