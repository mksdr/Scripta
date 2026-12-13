import { Hono } from 'hono';
import { sql } from 'drizzle-orm';
import type { HealthResponse } from '@scripta/protocol';
import type { ScriptaDb } from '../db/client.ts';
import type { RuntimeConfig } from '../env.ts';

export function createHealthRouter(db: ScriptaDb, config: RuntimeConfig): Hono {
  const router = new Hono();

  router.get('/', async (c) => {
    let dbOk = true;
    try {
      await db.execute(sql`SELECT 1`);
    } catch {
      dbOk = false;
    }

    const body: HealthResponse = {
      status: dbOk ? 'ok' : 'degraded',
      database: dbOk ? 'ok' : 'error',
      readOnly: config.emergencyReadOnly,
      timestamp: new Date().toISOString(),
    };

    return c.json(body, dbOk ? 200 : 503);
  });

  return router;
}
