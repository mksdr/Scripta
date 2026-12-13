import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  customType,
  index,
  jsonb,
  pgTable,
  smallint,
  text,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import type { Argon2idParams } from '@scripta/protocol';

function hexToUint8Array(hex: string): Uint8Array {
  const clean = hex.startsWith('\\x') || hex.startsWith('0x') ? hex.slice(2) : hex;
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

/**
 * Portable PostgreSQL BYTEA column mapping Uint8Array across Neon HTTP, PGlite, and node-postgres.
 */
export const bytea = customType<{ data: Uint8Array; driverData: Uint8Array | string }>({
  dataType() {
    return 'bytea';
  },
  toDriver(value: Uint8Array): Uint8Array {
    return value;
  },
  fromDriver(value: Uint8Array | string): Uint8Array {
    if (value instanceof Uint8Array) {
      return new Uint8Array(value);
    }
    if (typeof value === 'string') {
      return hexToUint8Array(value);
    }
    throw new Error('Unexpected BYTEA driver value type.');
  },
});

export const notes = pgTable(
  'notes',
  {
    id: uuid('id').primaryKey(),
    slug: varchar('slug', { length: 64 }).notNull().unique(),
    ciphertext: bytea('ciphertext').notNull(),
    nonce: bytea('nonce').notNull(),
    salt: bytea('salt'),
    encryptionMode: smallint('encryption_mode').notNull(),
    cryptoVersion: smallint('crypto_version').notNull(),
    keyVersion: smallint('key_version'),
    kdfParams: jsonb('kdf_params').$type<Argon2idParams | null>(),
    managementTokenHash: bytea('management_token_hash').notNull(),
    revision: bigint('revision', { mode: 'number' }).notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    index('idx_notes_expires_at').on(table.expiresAt),
    index('idx_notes_public_key_version').on(table.encryptionMode, table.keyVersion),
    check('chk_notes_slug_format', sql`${table.slug} ~ '^[a-z0-9_-]{3,64}$'`),
    check('chk_notes_nonce_len', sql`octet_length(${table.nonce}) = 12`),
    check('chk_notes_salt_len', sql`${table.salt} IS NULL OR octet_length(${table.salt}) >= 16`),
    check('chk_notes_token_hash_len', sql`octet_length(${table.managementTokenHash}) = 32`),
    check(
      'chk_notes_ciphertext_len',
      sql`octet_length(${table.ciphertext}) >= 16 AND octet_length(${table.ciphertext}) <= 266256`,
    ),
    check('chk_notes_encryption_mode', sql`${table.encryptionMode} IN (1, 2, 3)`),
    check('chk_notes_crypto_version', sql`${table.cryptoVersion} >= 1`),
    check('chk_notes_revision', sql`${table.revision} >= 1`),
    check('chk_notes_expires_after_created', sql`${table.expiresAt} > ${table.createdAt}`),
    check(
      'chk_notes_mode_fields',
      sql`(
        (${table.encryptionMode} = 1 AND ${table.keyVersion} IS NOT NULL AND ${table.keyVersion} >= 1 AND ${table.salt} IS NULL AND ${table.kdfParams} IS NULL)
        OR (${table.encryptionMode} = 2 AND ${table.keyVersion} IS NULL AND ${table.salt} IS NOT NULL AND ${table.kdfParams} IS NOT NULL)
        OR (${table.encryptionMode} = 3 AND ${table.keyVersion} IS NULL AND ${table.salt} IS NULL AND ${table.kdfParams} IS NULL)
      )`,
    ),
  ],
);

export type NoteRow = typeof notes.$inferSelect;
export type NewNoteRow = typeof notes.$inferInsert;

export const slugTombstones = pgTable(
  'slug_tombstones',
  {
    slug: varchar('slug', { length: 64 }).primaryKey(),
    reason: varchar('reason', { length: 16 }).notNull(),
    deletedTokenHash: bytea('deleted_token_hash'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    reusableAfter: timestamp('reusable_after', { withTimezone: true }).notNull(),
  },
  (table) => [
    index('idx_slug_tombstones_reusable_after').on(table.reusableAfter),
    check('chk_slug_tombstones_reason', sql`${table.reason} IN ('deleted', 'expired', 'removed')`),
    check(
      'chk_slug_tombstones_token_hash_len',
      sql`${table.deletedTokenHash} IS NULL OR octet_length(${table.deletedTokenHash}) = 32`,
    ),
  ],
);

export type SlugTombstoneRow = typeof slugTombstones.$inferSelect;

export const abuseReports = pgTable(
  'abuse_reports',
  {
    id: uuid('id').primaryKey(),
    slug: varchar('slug', { length: 64 }).notNull(),
    reason: varchar('reason', { length: 32 }).notNull(),
    details: text('details'),
    status: varchar('status', { length: 16 }).notNull().default('open'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_abuse_reports_status_created').on(table.status, table.createdAt),
    index('idx_abuse_reports_slug').on(table.slug),
    check(
      'chk_abuse_reports_status',
      sql`${table.status} IN ('open', 'reviewed', 'actioned', 'dismissed')`,
    ),
  ],
);

export type AbuseReportRow = typeof abuseReports.$inferSelect;
