import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import * as schema from './schema.ts';
import { lockNotesStorage, type ScriptaDb } from './client.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = path.resolve(__dirname, '../../migrations');

export interface PgliteTestContext {
  readonly client: PGlite;
  readonly db: ScriptaDb;
  close(): Promise<void>;
}

/**
 * Creates an embedded PostgreSQL (PGlite) database and applies the tracked Drizzle SQL migrations.
 * Used exclusively by local dev (`dev:node`) and automated integration/E2E tests.
 * Never imported by the Cloudflare Worker entrypoint (`src/index.ts`).
 */
export async function createMigratedPgliteDb(dataDir?: string): Promise<PgliteTestContext> {
  const client = dataDir ? new PGlite(dataDir) : new PGlite();
  await applySqlMigrations(client);
  const pgliteDb = drizzlePglite({ client, schema });
  const withNotesStorageLock: ScriptaDb['withNotesStorageLock'] = (write) =>
    pgliteDb.transaction(async (tx) => {
      await tx.execute(lockNotesStorage);
      return write(tx as unknown as ScriptaDb);
    });
  const db = Object.assign(pgliteDb, { withNotesStorageLock }) as unknown as ScriptaDb;
  return {
    client,
    db,
    async close() {
      await client.close();
    },
  };
}

export async function applySqlMigrations(client: PGlite): Promise<void> {
  const journalPath = path.join(MIGRATIONS_DIR, 'meta', '_journal.json');
  const journalRaw = await readFile(journalPath, 'utf-8');
  const journal = JSON.parse(journalRaw) as {
    entries: Array<{ idx: number; tag: string }>;
  };

  for (const entry of journal.entries) {
    const sqlPath = path.join(MIGRATIONS_DIR, `${entry.tag}.sql`);
    const migrationSql = await readFile(sqlPath, 'utf-8');
    // Split Drizzle statement breakpoints and execute sequentially
    const statements = migrationSql
      .split('--> statement-breakpoint')
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    for (const stmt of statements) {
      await client.exec(stmt);
    }
  }
}
