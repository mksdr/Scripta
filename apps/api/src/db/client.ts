import { sql } from 'drizzle-orm';
import type { RunnableQuery } from 'drizzle-orm/runnable-query';
import { neon } from '@neondatabase/serverless';
import { drizzle as drizzleNeon, type NeonHttpDatabase } from 'drizzle-orm/neon-http';
import * as schema from './schema.ts';

type Database = NeonHttpDatabase<typeof schema>;
type NoteWrite<T> = RunnableQuery<T, 'pg'> & PromiseLike<T>;

// Take the lock before the write statement so it sees the preceding commit.
export const lockNotesWrites = sql`SELECT pg_advisory_xact_lock(622901307)`;

export type ScriptaDb = Database & {
  withNotesWriteLock<T>(write: (db: Database) => NoteWrite<T>): Promise<T>;
};

export function createNeonDb(databaseUrl: string): ScriptaDb {
  if (!databaseUrl || databaseUrl.trim().length === 0) {
    throw new Error('DATABASE_URL is not configured.');
  }
  const client = neon(databaseUrl, { isolationLevel: 'ReadCommitted' });
  const db = drizzleNeon({ client, schema });
  return Object.assign(db, {
    async withNotesWriteLock<T>(write: (db: Database) => NoteWrite<T>) {
      const [, rows] = await db.batch([db.execute(lockNotesWrites), write(db)]);
      return rows;
    },
  });
}
