import { and, eq, gt, lt, sql } from 'drizzle-orm';
import {
  CURRENT_CRYPTO_VERSION,
  ENCRYPTION_MODE_CODE,
  computeExpiresAt,
  encryptionModeFromCode,
  isWithinMaxRetention,
  validateSlug,
  type CreateNoteRequest,
  type CreateNoteResponse,
  type GetNoteResponse,
  type RotateTokenRequest,
  type RotateTokenResponse,
  type UpdateNoteRequest,
  type UpdateNoteResponse,
  type UpdateSettingsRequest,
  type UpdateSettingsResponse,
} from '@scripta/protocol';
import {
  constantTimeEqual,
  decodeBase64Url,
  decryptPublicModeNote,
  encodeBase64Url,
  encryptPublicModeNote,
  generateRandomSlug,
  generateUuidV4,
  verifyManagementToken,
} from '@scripta/crypto/core';
import type { PublicEncryptionKeyring } from '../crypto/public-keyring.ts';
import type { ScriptaDb } from '../db/client.ts';
import { notes, slugTombstones, type NoteRow } from '../db/schema.ts';
import type { RuntimeConfig } from '../env.ts';
import { ApiServiceError } from './errors.ts';

function isPgErrorCode(error: unknown, targetCode: string): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current !== null && typeof current === 'object'; depth += 1) {
    const rec = current as { code?: unknown; cause?: unknown };
    if (rec.code === targetCode) {
      return true;
    }
    current = rec.cause;
  }
  return false;
}

function assertValidSlugOrThrow(rawSlug: string): string {
  const result = validateSlug(rawSlug);
  if (!result.ok) {
    throw new ApiServiceError(400, result.code, result.message);
  }
  return result.slug;
}

function parseBearerTokenOrThrow(authHeader: string | undefined): string {
  if (!authHeader) {
    throw new ApiServiceError(
      401,
      'UNAUTHORIZED',
      'Authorization Bearer management token is required.',
    );
  }
  const match = /^Bearer\s+([A-Za-z0-9_-]+)$/.exec(authHeader.trim());
  if (!match?.[1]) {
    throw new ApiServiceError(401, 'UNAUTHORIZED', 'Malformed Authorization Bearer header.');
  }
  return match[1];
}

function bytesToHex(bytes: Uint8Array): string {
  let hex = '';
  for (let i = 0; i < bytes.byteLength; i += 1) {
    hex += bytes[i]!.toString(16).padStart(2, '0');
  }
  return hex;
}

export interface NotesServiceDeps {
  readonly db: ScriptaDb;
  readonly keyring: PublicEncryptionKeyring;
  readonly config: RuntimeConfig;
  readonly now?: () => Date;
}

export class NotesService {
  private readonly db: ScriptaDb;
  private readonly keyring: PublicEncryptionKeyring;
  private readonly config: RuntimeConfig;
  private readonly now: () => Date;

  constructor(deps: NotesServiceDeps) {
    this.db = deps.db;
    this.keyring = deps.keyring;
    this.config = deps.config;
    this.now = deps.now ?? (() => new Date());
  }

  private assertWritable(): void {
    if (this.config.emergencyReadOnly) {
      throw new ApiServiceError(
        503,
        'SERVICE_UNAVAILABLE',
        'Scripta is temporarily in read-only maintenance mode.',
      );
    }
  }

  private storageQuotaPredicate(nowDate: Date, additionalBytes: number, creating = false) {
    const activeNoteLimit = creating
      ? sql`count(*) < ${this.config.maxTotalActiveNotes} AND`
      : sql``;
    return sql`(
      SELECT ${activeNoteLimit}
        coalesce(sum(octet_length(${notes.ciphertext})), 0) + ${additionalBytes}::bigint
          <= ${this.config.maxTotalStorageBytes}
      FROM ${notes}
      WHERE ${notes.expiresAt} > ${nowDate.toISOString()}::timestamptz
    )`;
  }

  private storageLimitError(): ApiServiceError {
    return new ApiServiceError(
      503,
      'STORAGE_LIMIT_REACHED',
      'Service storage capacity limit has been reached.',
    );
  }

  private async assertSlugNotTombstoned(slug: string, nowDate: Date): Promise<void> {
    const tombstoneRows = await this.db
      .select({ reusableAfter: slugTombstones.reusableAfter })
      .from(slugTombstones)
      .where(and(eq(slugTombstones.slug, slug), gt(slugTombstones.reusableAfter, nowDate)))
      .limit(1);

    if (tombstoneRows.length > 0) {
      throw new ApiServiceError(
        409,
        'SLUG_UNAVAILABLE',
        'This URL path was recently deleted or expired and is temporarily unavailable for reuse.',
      );
    }
  }

  async getNoteBySlug(rawSlug: string): Promise<GetNoteResponse> {
    const slug = assertValidSlugOrThrow(rawSlug);
    const nowDate = this.now();

    const rows = await this.db
      .select()
      .from(notes)
      .where(and(eq(notes.slug, slug), gt(notes.expiresAt, nowDate)))
      .limit(1);

    const row = rows[0];
    if (!row) {
      throw new ApiServiceError(404, 'NOTE_NOT_FOUND', 'Note not found or expired.');
    }

    return this.formatGetResponse(row);
  }

  private async formatGetResponse(row: NoteRow): Promise<GetNoteResponse> {
    const mode = encryptionModeFromCode(row.encryptionMode);
    if (!mode) {
      throw new ApiServiceError(
        500,
        'INTERNAL_ERROR',
        'Stored note has an unrecognized encryption mode.',
      );
    }

    const base = {
      id: row.id,
      slug: row.slug,
      cryptoVersion: row.cryptoVersion as 1,
      revision: Number(row.revision),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      expiresAt: row.expiresAt.toISOString(),
    };

    if (mode === 'public') {
      if (row.keyVersion === null) {
        throw new ApiServiceError(
          500,
          'INTERNAL_ERROR',
          'Public note is missing encryption key version.',
        );
      }
      const keyBytes = this.keyring.getKey(row.keyVersion);
      if (!keyBytes) {
        throw new ApiServiceError(
          500,
          'INTERNAL_ERROR',
          'Required server decryption key version is unavailable.',
        );
      }

      const payload = await decryptPublicModeNote({
        noteId: row.id,
        slug: row.slug,
        cryptoVersion: row.cryptoVersion,
        keyVersion: row.keyVersion,
        keyBytes,
        ciphertextBytes: row.ciphertext,
        nonceBytes: row.nonce,
      });

      return {
        ...base,
        encryptionMode: 'public',
        payload,
      };
    }

    if (mode === 'password') {
      if (!row.salt || !row.kdfParams) {
        throw new ApiServiceError(500, 'INTERNAL_ERROR', 'Password note is missing KDF metadata.');
      }
      return {
        ...base,
        encryptionMode: 'password',
        ciphertext: encodeBase64Url(row.ciphertext),
        nonce: encodeBase64Url(row.nonce),
        salt: encodeBase64Url(row.salt),
        kdfParams: row.kdfParams,
      };
    }

    return {
      ...base,
      encryptionMode: 'key',
      ciphertext: encodeBase64Url(row.ciphertext),
      nonce: encodeBase64Url(row.nonce),
    };
  }

  async createNote(input: CreateNoteRequest): Promise<CreateNoteResponse> {
    this.assertWritable();

    const nowDate = this.now();
    const expiresAt = computeExpiresAt(input.expiresIn, nowDate);
    if (!isWithinMaxRetention(expiresAt, nowDate)) {
      throw new ApiServiceError(
        400,
        'INVALID_REQUEST',
        'Requested expiration exceeds retention limit.',
      );
    }

    const tokenHashBytes = decodeBase64Url(input.managementTokenHash);

    if (input.encryptionMode === 'public') {
      const noteId = input.id ?? generateUuidV4();
      const slug = input.slug ? assertValidSlugOrThrow(input.slug) : generateRandomSlug();

      const { version: keyVersion, keyBytes } = this.keyring.getActiveKey();
      const encrypted = await encryptPublicModeNote({
        noteId,
        slug,
        keyVersion,
        keyBytes,
        payload: input.payload,
      });

      return this.insertNoteRow({
        id: noteId,
        slug,
        ciphertext: encrypted.ciphertextBytes,
        nonce: encrypted.nonceBytes,
        salt: null,
        encryptionMode: ENCRYPTION_MODE_CODE.public,
        cryptoVersion: CURRENT_CRYPTO_VERSION,
        keyVersion,
        kdfParams: null,
        managementTokenHash: tokenHashBytes,
        revision: 1,
        createdAt: nowDate,
        updatedAt: nowDate,
        expiresAt,
      });
    }

    const slug = assertValidSlugOrThrow(input.slug);

    const ciphertextBytes = decodeBase64Url(input.ciphertext);
    const nonceBytes = decodeBase64Url(input.nonce);

    if (input.encryptionMode === 'password') {
      const saltBytes = decodeBase64Url(input.salt);
      return this.insertNoteRow({
        id: input.id,
        slug,
        ciphertext: ciphertextBytes,
        nonce: nonceBytes,
        salt: saltBytes,
        encryptionMode: ENCRYPTION_MODE_CODE.password,
        cryptoVersion: input.cryptoVersion,
        keyVersion: null,
        kdfParams: input.kdfParams,
        managementTokenHash: tokenHashBytes,
        revision: 1,
        createdAt: nowDate,
        updatedAt: nowDate,
        expiresAt,
      });
    }

    return this.insertNoteRow({
      id: input.id,
      slug,
      ciphertext: ciphertextBytes,
      nonce: nonceBytes,
      salt: null,
      encryptionMode: ENCRYPTION_MODE_CODE.key,
      cryptoVersion: input.cryptoVersion,
      keyVersion: null,
      kdfParams: null,
      managementTokenHash: tokenHashBytes,
      revision: 1,
      createdAt: nowDate,
      updatedAt: nowDate,
      expiresAt,
    });
  }

  private async insertNoteRow(values: NoteRow): Promise<CreateNoteResponse> {
    try {
      const now = this.now();
      const inserted = await this.db.withNotesWriteLock((db) =>
        db
          .insert(notes)
          .select(
            sql`
          SELECT
            ${values.id}::uuid,
            ${values.slug}::varchar,
            ${sql.param(values.ciphertext, notes.ciphertext)}::bytea,
            ${sql.param(values.nonce, notes.nonce)}::bytea,
            ${sql.param(values.salt, notes.salt)}::bytea,
            ${values.encryptionMode}::smallint,
            ${values.cryptoVersion}::smallint,
            ${values.keyVersion}::smallint,
            ${sql.param(values.kdfParams, notes.kdfParams)}::jsonb,
            ${sql.param(values.managementTokenHash, notes.managementTokenHash)}::bytea,
            ${values.revision}::bigint,
            ${values.createdAt.toISOString()}::timestamptz,
            ${values.updatedAt.toISOString()}::timestamptz,
            ${values.expiresAt.toISOString()}::timestamptz
          WHERE ${this.storageQuotaPredicate(now, values.ciphertext.byteLength, true)}
            AND NOT EXISTS (
              SELECT 1 FROM ${slugTombstones}
              WHERE ${slugTombstones.slug} = ${values.slug}
                AND ${slugTombstones.reusableAfter} > ${now.toISOString()}::timestamptz
            )
        `,
          )
          .returning(),
      );
      const row = inserted[0];
      if (!row) {
        await this.assertSlugNotTombstoned(values.slug, now);
        throw this.storageLimitError();
      }

      const mode = encryptionModeFromCode(row.encryptionMode);
      if (!mode) {
        throw new ApiServiceError(500, 'INTERNAL_ERROR', 'Invalid stored encryption mode.');
      }

      return {
        id: row.id,
        slug: row.slug,
        encryptionMode: mode,
        cryptoVersion: row.cryptoVersion as 1,
        revision: Number(row.revision),
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
        expiresAt: row.expiresAt.toISOString(),
      };
    } catch (error) {
      if (isPgErrorCode(error, '23505')) {
        throw new ApiServiceError(
          409,
          'SLUG_TAKEN',
          'A note already exists at this URL path. Choose a different path.',
        );
      }
      throw error;
    }
  }

  private async fetchAndAuthorizeNote(
    rawSlug: string,
    authHeader: string | undefined,
  ): Promise<{ slug: string; note: NoteRow; presentedToken: string }> {
    const slug = assertValidSlugOrThrow(rawSlug);
    const presentedToken = parseBearerTokenOrThrow(authHeader);
    const nowDate = this.now();

    const rows = await this.db
      .select()
      .from(notes)
      .where(and(eq(notes.slug, slug), gt(notes.expiresAt, nowDate)))
      .limit(1);

    const existing = rows[0];
    if (!existing) {
      throw new ApiServiceError(404, 'NOTE_NOT_FOUND', 'Note not found or expired.');
    }

    const authorized = await verifyManagementToken(presentedToken, existing.managementTokenHash);
    if (!authorized) {
      throw new ApiServiceError(403, 'FORBIDDEN', 'Invalid management token.');
    }

    return { slug, note: existing, presentedToken };
  }

  async updateNote(
    rawSlug: string,
    authHeader: string | undefined,
    input: UpdateNoteRequest,
  ): Promise<UpdateNoteResponse> {
    this.assertWritable();
    const { slug, note } = await this.fetchAndAuthorizeNote(rawSlug, authHeader);
    const nowDate = this.now();

    if (Number(note.revision) !== input.expectedRevision) {
      throw new ApiServiceError(
        409,
        'REVISION_CONFLICT',
        'The note was updated by another request. Reload the latest version and try again.',
      );
    }

    const nextExpiresAt = input.expiresIn
      ? computeExpiresAt(input.expiresIn, nowDate)
      : note.expiresAt;
    if (!isWithinMaxRetention(nextExpiresAt, nowDate)) {
      throw new ApiServiceError(400, 'INVALID_REQUEST', 'Expiration exceeds maximum retention.');
    }

    let updateSet: Partial<typeof notes.$inferInsert> & Pick<NoteRow, 'ciphertext'>;

    if (input.encryptionMode === 'public') {
      const { version: keyVersion, keyBytes } = this.keyring.getActiveKey();
      const encrypted = await encryptPublicModeNote({
        noteId: note.id,
        slug,
        keyVersion,
        keyBytes,
        payload: input.payload,
      });

      updateSet = {
        ciphertext: encrypted.ciphertextBytes,
        nonce: encrypted.nonceBytes,
        salt: null,
        encryptionMode: ENCRYPTION_MODE_CODE.public,
        cryptoVersion: CURRENT_CRYPTO_VERSION,
        keyVersion,
        kdfParams: null,
        updatedAt: nowDate,
        expiresAt: nextExpiresAt,
      };
    } else {
      const nextNonce = decodeBase64Url(input.nonce);
      // Reject accidental nonce reuse when updating an encrypted note
      if (constantTimeEqual(nextNonce, note.nonce)) {
        throw new ApiServiceError(
          400,
          'NONCE_REUSED',
          'A fresh 96-bit cryptographic nonce is required for every update.',
        );
      }

      const nextCiphertext = decodeBase64Url(input.ciphertext);

      if (input.encryptionMode === 'password') {
        updateSet = {
          ciphertext: nextCiphertext,
          nonce: nextNonce,
          salt: decodeBase64Url(input.salt),
          encryptionMode: ENCRYPTION_MODE_CODE.password,
          cryptoVersion: input.cryptoVersion,
          keyVersion: null,
          kdfParams: input.kdfParams,
          updatedAt: nowDate,
          expiresAt: nextExpiresAt,
        };
      } else {
        updateSet = {
          ciphertext: nextCiphertext,
          nonce: nextNonce,
          salt: null,
          encryptionMode: ENCRYPTION_MODE_CODE.key,
          cryptoVersion: input.cryptoVersion,
          keyVersion: null,
          kdfParams: null,
          updatedAt: nowDate,
          expiresAt: nextExpiresAt,
        };
      }
    }

    const addedBytes = updateSet.ciphertext.byteLength - note.ciphertext.byteLength;
    const write = (db: Pick<ScriptaDb, 'update'>) =>
      db
        .update(notes)
        .set({
          ...updateSet,
          revision: sql`${notes.revision} + 1`,
        })
        .where(
          and(
            eq(notes.id, note.id),
            eq(notes.revision, input.expectedRevision),
            gt(notes.expiresAt, nowDate),
            addedBytes > 0 ? this.storageQuotaPredicate(nowDate, addedBytes) : undefined,
          ),
        )
        .returning();

    const [updated] =
      addedBytes > 0 ? await this.db.withNotesWriteLock(write) : await write(this.db);
    if (!updated) {
      if (addedBytes > 0) {
        const [current] = await this.db
          .select({ id: notes.id })
          .from(notes)
          .where(
            and(
              eq(notes.id, note.id),
              eq(notes.revision, input.expectedRevision),
              gt(notes.expiresAt, nowDate),
            ),
          );
        if (current) throw this.storageLimitError();
      }
      throw new ApiServiceError(
        409,
        'REVISION_CONFLICT',
        'Concurrent modification detected. Reload the note and retry.',
      );
    }

    const mode = encryptionModeFromCode(updated.encryptionMode)!;
    return {
      id: updated.id,
      slug: updated.slug,
      encryptionMode: mode,
      cryptoVersion: updated.cryptoVersion as 1,
      revision: Number(updated.revision),
      createdAt: updated.createdAt.toISOString(),
      updatedAt: updated.updatedAt.toISOString(),
      expiresAt: updated.expiresAt.toISOString(),
    };
  }

  async updateSettings(
    rawSlug: string,
    authHeader: string | undefined,
    input: UpdateSettingsRequest,
  ): Promise<UpdateSettingsResponse> {
    this.assertWritable();
    const { slug, note } = await this.fetchAndAuthorizeNote(rawSlug, authHeader);
    const nowDate = this.now();

    if (Number(note.revision) !== input.expectedRevision) {
      throw new ApiServiceError(
        409,
        'REVISION_CONFLICT',
        'The note was updated by another request. Reload and retry.',
      );
    }

    const nextExpiresAt = computeExpiresAt(input.expiresIn, nowDate);
    if (!isWithinMaxRetention(nextExpiresAt, nowDate)) {
      throw new ApiServiceError(400, 'INVALID_REQUEST', 'Expiration exceeds maximum retention.');
    }

    const updatedRows = await this.db
      .update(notes)
      .set({
        expiresAt: nextExpiresAt,
        updatedAt: nowDate,
        revision: sql`${notes.revision} + 1`,
      })
      .where(
        and(
          eq(notes.slug, slug),
          eq(notes.revision, input.expectedRevision),
          gt(notes.expiresAt, nowDate),
        ),
      )
      .returning();

    const updated = updatedRows[0];
    if (!updated) {
      throw new ApiServiceError(
        409,
        'REVISION_CONFLICT',
        'Concurrent modification detected. Reload and retry.',
      );
    }

    return {
      id: updated.id,
      slug: updated.slug,
      revision: Number(updated.revision),
      updatedAt: updated.updatedAt.toISOString(),
      expiresAt: updated.expiresAt.toISOString(),
    };
  }

  async rotateManagementToken(
    rawSlug: string,
    authHeader: string | undefined,
    input: RotateTokenRequest,
  ): Promise<RotateTokenResponse> {
    this.assertWritable();
    const { slug, note } = await this.fetchAndAuthorizeNote(rawSlug, authHeader);
    const nowDate = this.now();

    if (Number(note.revision) !== input.expectedRevision) {
      throw new ApiServiceError(
        409,
        'REVISION_CONFLICT',
        'The note was updated by another request. Reload and retry.',
      );
    }

    const newHashBytes = decodeBase64Url(input.newManagementTokenHash);
    if (constantTimeEqual(newHashBytes, note.managementTokenHash)) {
      throw new ApiServiceError(
        400,
        'INVALID_REQUEST',
        'New management token must differ from the current token.',
      );
    }

    const updatedRows = await this.db
      .update(notes)
      .set({
        managementTokenHash: newHashBytes,
        updatedAt: nowDate,
        revision: sql`${notes.revision} + 1`,
      })
      .where(
        and(
          eq(notes.slug, slug),
          eq(notes.revision, input.expectedRevision),
          gt(notes.expiresAt, nowDate),
        ),
      )
      .returning();

    const updated = updatedRows[0];
    if (!updated) {
      throw new ApiServiceError(
        409,
        'REVISION_CONFLICT',
        'Concurrent modification detected. Reload and retry.',
      );
    }

    return {
      id: updated.id,
      slug: updated.slug,
      revision: Number(updated.revision),
      updatedAt: updated.updatedAt.toISOString(),
    };
  }

  /**
   * Immediately deletes a note and inserts a reuse-cooldown tombstone atomically.
   * Idempotent for authorized owners retrying DELETE with the valid management token.
   */
  async deleteNote(rawSlug: string, authHeader: string | undefined): Promise<void> {
    const slug = assertValidSlugOrThrow(rawSlug);
    const presentedToken = parseBearerTokenOrThrow(authHeader);
    const nowDate = this.now();
    const reusableAfter = new Date(
      nowDate.getTime() + this.config.slugTombstoneDays * 86_400 * 1_000,
    );

    const existingRows = await this.db
      .select()
      .from(notes)
      .where(and(eq(notes.slug, slug), gt(notes.expiresAt, nowDate)))
      .limit(1);

    const existing = existingRows[0];
    if (existing) {
      const authorized = await verifyManagementToken(presentedToken, existing.managementTokenHash);
      if (!authorized) {
        throw new ApiServiceError(403, 'FORBIDDEN', 'Invalid management token.');
      }

      const tokenHex = bytesToHex(existing.managementTokenHash);
      const result = await this.db.withNotesWriteLock((db) =>
        db.execute(sql`
        WITH deleted AS (
          DELETE FROM notes
          WHERE id = ${existing.id} AND management_token_hash = decode(${tokenHex}, 'hex')
          RETURNING slug, management_token_hash
        )
        INSERT INTO slug_tombstones (slug, reason, deleted_token_hash, created_at, reusable_after)
        SELECT slug, 'deleted', management_token_hash, ${nowDate.toISOString()}::timestamptz, ${reusableAfter.toISOString()}::timestamptz
        FROM deleted
        ON CONFLICT (slug) DO UPDATE SET
          reason = EXCLUDED.reason,
          deleted_token_hash = EXCLUDED.deleted_token_hash,
          created_at = EXCLUDED.created_at,
          reusable_after = EXCLUDED.reusable_after
        RETURNING slug
      `),
      );
      if (result.rows.length > 0) return;
    }

    // A concurrent DELETE can win after authorization. Never accept a stale
    // tombstone for a slug that has since been reused.
    const tombstoneRows = await this.db
      .select()
      .from(slugTombstones)
      .where(
        and(
          eq(slugTombstones.slug, slug),
          eq(slugTombstones.reason, 'deleted'),
          gt(slugTombstones.reusableAfter, nowDate),
          sql`NOT EXISTS (SELECT 1 FROM ${notes} WHERE ${notes.slug} = ${slug})`,
        ),
      )
      .limit(1);

    const tombstone = tombstoneRows[0];
    if (tombstone?.deletedTokenHash) {
      const isSameOwner = await verifyManagementToken(presentedToken, tombstone.deletedTokenHash);
      if (isSameOwner) {
        return;
      }
    }

    if (existing) {
      throw new ApiServiceError(
        409,
        'REVISION_CONFLICT',
        'The note changed before deletion. Reload and retry with the current management token.',
      );
    }

    throw new ApiServiceError(404, 'NOTE_NOT_FOUND', 'Note not found or expired.');
  }

  /**
   * Batch cleanup executed by Cloudflare Cron Trigger.
   * Moves expired notes to tombstones atomically and prunes expired tombstones.
   */
  async purgeExpiredNotes(batchSize = 500): Promise<{
    purgedNotes: number;
    prunedTombstones: number;
  }> {
    const nowDate = this.now();
    const tombstoneMs = this.config.slugTombstoneDays * 86_400 * 1_000;
    const nowIso = nowDate.toISOString();

    const purgeResult = await this.db.withNotesWriteLock((db) =>
      db.execute(sql`
      WITH expired AS (
        SELECT id, slug, expires_at
        FROM notes
        WHERE expires_at <= ${nowIso}::timestamptz
        ORDER BY expires_at ASC
        LIMIT ${batchSize}
      ),
      deleted AS (
        DELETE FROM notes
        WHERE id IN (SELECT id FROM expired)
          AND expires_at <= ${nowIso}::timestamptz
        RETURNING slug, expires_at
      ),
      recorded AS (
        INSERT INTO slug_tombstones (slug, reason, deleted_token_hash, created_at, reusable_after)
        SELECT
          slug,
          'expired',
          NULL,
          ${nowIso}::timestamptz,
          expires_at + (${tombstoneMs}::bigint * interval '1 millisecond')
        FROM deleted
        ON CONFLICT (slug) DO UPDATE SET
          reason = EXCLUDED.reason,
          deleted_token_hash = NULL,
          created_at = EXCLUDED.created_at,
          reusable_after = GREATEST(slug_tombstones.reusable_after, EXCLUDED.reusable_after)
        RETURNING slug
      )
      SELECT count(*)::int AS purged_count FROM deleted
    `),
    );

    const pruned = await this.db
      .delete(slugTombstones)
      .where(lt(slugTombstones.reusableAfter, nowDate))
      .returning({ slug: slugTombstones.slug });

    const rows = (purgeResult as { rows?: Array<{ purged_count?: number }> }).rows;
    const purgedNotes = Number(rows?.[0]?.purged_count ?? 0);

    return {
      purgedNotes,
      prunedTombstones: pruned.length,
    };
  }

  /**
   * Operator key rotation utility for Public Mode notes ONLY.
   * Re-encrypts a batch of public notes from oldKeyVersion to the active key version with fresh nonces.
   */
  async reencryptPublicNotesBatch(
    oldKeyVersion: number,
    batchSize = 100,
  ): Promise<{ rotatedCount: number; activeKeyVersion: number }> {
    const active = this.keyring.getActiveKey();
    if (oldKeyVersion === active.version) {
      return { rotatedCount: 0, activeKeyVersion: active.version };
    }

    const oldKeyBytes = this.keyring.getKey(oldKeyVersion);
    if (!oldKeyBytes) {
      throw new ApiServiceError(
        400,
        'INVALID_REQUEST',
        `Key version ${oldKeyVersion} is not present in PUBLIC_ENCRYPTION_KEYS.`,
      );
    }

    const nowDate = this.now();
    const candidates = await this.db
      .select()
      .from(notes)
      .where(
        and(
          eq(notes.encryptionMode, ENCRYPTION_MODE_CODE.public),
          eq(notes.keyVersion, oldKeyVersion),
          gt(notes.expiresAt, nowDate),
        ),
      )
      .limit(batchSize);

    let rotatedCount = 0;

    for (const row of candidates) {
      const payload = await decryptPublicModeNote({
        noteId: row.id,
        slug: row.slug,
        cryptoVersion: row.cryptoVersion,
        keyVersion: oldKeyVersion,
        keyBytes: oldKeyBytes,
        ciphertextBytes: row.ciphertext,
        nonceBytes: row.nonce,
      });

      const reencrypted = await encryptPublicModeNote({
        noteId: row.id,
        slug: row.slug,
        keyVersion: active.version,
        keyBytes: active.keyBytes,
        payload,
      });

      const updated = await this.db
        .update(notes)
        .set({
          ciphertext: reencrypted.ciphertextBytes,
          nonce: reencrypted.nonceBytes,
          keyVersion: active.version,
          updatedAt: this.now(),
        })
        .where(
          and(
            eq(notes.id, row.id),
            eq(notes.revision, row.revision),
            eq(notes.keyVersion, oldKeyVersion),
          ),
        )
        .returning({ id: notes.id });

      if (updated.length > 0) {
        rotatedCount += 1;
      }
    }

    return {
      rotatedCount,
      activeKeyVersion: active.version,
    };
  }

  /**
   * Operator abuse takedown utility (never decrypts private notes).
   * Removes the note and locks the slug under a 365-day 'removed' tombstone.
   */
  async removeNoteByOperator(rawSlug: string, cooldownDays = 365): Promise<{ removed: boolean }> {
    const slug = assertValidSlugOrThrow(rawSlug);
    const nowDate = this.now();
    const reusableAfter = new Date(nowDate.getTime() + cooldownDays * 86_400 * 1_000);

    const result = await this.db.withNotesWriteLock((db) =>
      db.execute(sql`
        WITH deleted AS (
          DELETE FROM notes WHERE slug = ${slug}
          RETURNING slug
        )
        INSERT INTO slug_tombstones (slug, reason, deleted_token_hash, created_at, reusable_after)
        VALUES (${slug}, 'removed', NULL, ${nowDate.toISOString()}::timestamptz, ${reusableAfter.toISOString()}::timestamptz)
        ON CONFLICT (slug) DO UPDATE SET
          reason = EXCLUDED.reason,
          deleted_token_hash = EXCLUDED.deleted_token_hash,
          created_at = EXCLUDED.created_at,
          reusable_after = EXCLUDED.reusable_after
        RETURNING EXISTS (SELECT 1 FROM deleted) AS removed
      `),
    );

    return { removed: result.rows[0]?.removed === true };
  }
}
