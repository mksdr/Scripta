import { neon } from '@neondatabase/serverless';
import { drizzle as drizzleNeon, type NeonHttpDatabase } from 'drizzle-orm/neon-http';
import * as schema from './schema.ts';

export type ScriptaDb = NeonHttpDatabase<typeof schema>;

export function createNeonDb(databaseUrl: string): ScriptaDb {
  if (!databaseUrl || databaseUrl.trim().length === 0) {
    throw new Error('DATABASE_URL is not configured.');
  }
  const client = neon(databaseUrl);
  return drizzleNeon({ client, schema });
}
