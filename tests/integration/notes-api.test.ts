import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ARGON2ID_V1_DEFAULT, MAX_REQUEST_BODY_BYTES, type NotePayload } from '@scripta/protocol';
import {
  decryptKeyModeNote,
  decryptPasswordModeNote,
  encodeBase64Url,
  encryptKeyModeNote,
  encryptPasswordModeNote,
  generateManagementToken,
  generateNonce,
  generateUuidV4,
} from '@scripta/crypto';
import { createApp } from '../../apps/api/src/app.ts';
import { parsePublicKeyring } from '../../apps/api/src/crypto/public-keyring.ts';
import { createMigratedPgliteDb, type PgliteTestContext } from '../../apps/api/src/db/pglite.ts';
import { parseRuntimeConfig } from '../../apps/api/src/env.ts';
import { createMemoryRateLimitStore } from '../../apps/api/src/middleware/rate-limit.ts';
import type { SafeOperationalLogEntry } from '../../apps/api/src/middleware/safe-logger.ts';

const KEY_V1 = encodeBase64Url(new Uint8Array(32).fill(0x11));
const KEY_V2 = encodeBase64Url(new Uint8Array(32).fill(0x22));

const SAMPLE_PAYLOAD: NotePayload = {
  version: 1,
  title: 'Integration Test Note',
  format: 'markdown',
  content: '# Hello Scripta\n\nSecret plaintext should never sit unencrypted in Postgres.',
};

describe('Integration — Scripta API + PostgreSQL Migrations (PGlite)', () => {
  let pg: PgliteTestContext;
  let currentNow: Date;

  beforeEach(async () => {
    pg = await createMigratedPgliteDb();
    currentNow = new Date('2026-12-13T12:00:00.000Z');
  });

  afterEach(async () => {
    await pg.close();
  });

  function buildTestServer(overrides?: {
    keys?: string;
    activeKeyVersion?: string;
    emergencyReadOnly?: string;
    maxNotes?: string;
    maxStorageBytes?: string;
    rateLimitPerHour?: string;
    allowedOrigin?: string;
    logSink?: (entry: SafeOperationalLogEntry) => void;
  }) {
    const config = parseRuntimeConfig({
      ENVIRONMENT: 'test',
      EMERGENCY_READ_ONLY: overrides?.emergencyReadOnly ?? 'false',
      MAX_TOTAL_ACTIVE_NOTES: overrides?.maxNotes ?? '1000',
      MAX_TOTAL_STORAGE_BYTES: overrides?.maxStorageBytes,
      RATE_LIMIT_NOTE_CREATE_MAX: overrides?.rateLimitPerHour ?? '50',
      ALLOWED_ORIGIN: overrides?.allowedOrigin,
      SLUG_TOMBSTONE_DAYS: '30',
    });
    const keyring = parsePublicKeyring(
      overrides?.keys ?? `1:${KEY_V1}`,
      overrides?.activeKeyVersion ?? '1',
    );
    return createApp({
      db: pg.db,
      keyring,
      config,
      rateLimitStore: createMemoryRateLimitStore(),
      logSink: overrides?.logSink,
      now: () => new Date(currentNow.getTime()),
    });
  }

  it('serializes storage quota checks for concurrent updates and allows shrinking at capacity', async () => {
    const { app } = buildTestServer({ maxStorageBytes: '600' });
    const mgmt = await generateManagementToken();
    const headers = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${mgmt.token}`,
    };
    for (const slug of ['quota-one', 'quota-two']) {
      const created = await app.request('/api/v1/notes', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          slug,
          encryptionMode: 'public',
          expiresIn: '30d',
          managementTokenHash: mgmt.tokenHash,
          payload: SAMPLE_PAYLOAD,
        }),
      });
      expect(created.status).toBe(201);
    }

    const update = (slug: string, expectedRevision: number, content: string) =>
      app.request(`/api/v1/notes/${slug}`, {
        method: 'PUT',
        headers,
        body: JSON.stringify({
          expectedRevision,
          encryptionMode: 'public',
          payload: { ...SAMPLE_PAYLOAD, content },
        }),
      });
    const slugs = ['quota-one', 'quota-two'];
    const results = await Promise.all(slugs.map((slug) => update(slug, 1, 'a'.repeat(320))));
    expect(results.map((result) => result.status).sort()).toEqual([200, 503]);
    const successfulSlug = slugs[results.findIndex((result) => result.ok)]!;
    const rejectedSlug = slugs[results.findIndex((result) => !result.ok)]!;
    expect((await update(successfulSlug, 2, 'now smaller')).status).toBe(200);
    expect((await update(rejectedSlug, 1, 'a'.repeat(320))).status).toBe(200);
  });

  it('keeps operator takedowns atomic under the note creation lock', async () => {
    const { app, notesService } = buildTestServer();
    const owner = await generateManagementToken();
    const slug = 'operator-block';
    const create = () =>
      app.request('/api/v1/notes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slug,
          encryptionMode: 'public',
          expiresIn: '30d',
          managementTokenHash: owner.tokenHash,
          payload: SAMPLE_PAYLOAD,
        }),
      });
    expect((await create()).status).toBe(201);

    // A failed tombstone write must roll back the deletion.
    await pg.client.exec(
      "ALTER TABLE slug_tombstones ADD CONSTRAINT reject_removal CHECK (reason <> 'removed')",
    );
    await expect(notesService.removeNoteByOperator(slug)).rejects.toThrow();
    expect((await app.request(`/api/v1/notes/${slug}`)).status).toBe(200);
    await pg.client.exec('ALTER TABLE slug_tombstones DROP CONSTRAINT reject_removal');

    const lock = vi.spyOn(pg.db, 'withNotesWriteLock');
    expect(await notesService.removeNoteByOperator(slug)).toEqual({ removed: true });
    expect(lock).toHaveBeenCalledTimes(1);
    expect(await notesService.removeNoteByOperator(slug)).toEqual({ removed: false });
    expect((await create()).status).toBe(409);
  });

  it('blocks a pending create when deletion starts the slug cooldown', async () => {
    const { app } = buildTestServer();
    const owner = await generateManagementToken();
    const other = await generateManagementToken();
    const create = (managementTokenHash: string) =>
      app.request('/api/v1/notes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slug: 'reuse-race',
          encryptionMode: 'public',
          expiresIn: '30d',
          managementTokenHash,
          payload: SAMPLE_PAYLOAD,
        }),
      });
    expect((await create(owner.tokenHash)).status).toBe(201);

    const readyToInsert = Promise.withResolvers<void>();
    const allowInsert = Promise.withResolvers<void>();
    const withNotesWriteLock = pg.db.withNotesWriteLock;
    pg.db.withNotesWriteLock = async (write) => {
      pg.db.withNotesWriteLock = withNotesWriteLock;
      readyToInsert.resolve();
      await allowInsert.promise;
      return withNotesWriteLock(write);
    };

    const pendingCreate = create(other.tokenHash);
    try {
      await readyToInsert.promise;
      const deleted = await app.request('/api/v1/notes/reuse-race', {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${owner.token}` },
      });
      expect(deleted.status).toBe(204);
    } finally {
      allowInsert.resolve();
    }
    const response = await pendingCreate;
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ error: { code: 'SLUG_UNAVAILABLE' } });
  });

  it.each(['rotate', 'delete'])(
    'checks a concurrent %s after DELETE authorization',
    async (action) => {
      const { app } = buildTestServer();
      const owner = await generateManagementToken();
      const replacement = await generateManagementToken();
      const slug = 'delete-race';
      const url = `/api/v1/notes/${slug}`;
      const headers = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${owner.token}`,
      };
      const created = await app.request('/api/v1/notes', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          slug,
          encryptionMode: 'public',
          expiresIn: '30d',
          managementTokenHash: owner.tokenHash,
          payload: SAMPLE_PAYLOAD,
        }),
      });
      expect(created.status).toBe(201);

      // Let a second request commit between authorization and the conditional DELETE.
      const remove = () => app.request(url, { method: 'DELETE', headers });
      const withNotesWriteLock = pg.db.withNotesWriteLock;
      let concurrentStatus: number | undefined;
      pg.db.withNotesWriteLock = async (write) => {
        pg.db.withNotesWriteLock = withNotesWriteLock;
        const concurrent =
          action === 'delete'
            ? await remove()
            : await app.request(`${url}/token/rotate`, {
                method: 'POST',
                headers,
                body: JSON.stringify({
                  expectedRevision: 1,
                  newManagementTokenHash: replacement.tokenHash,
                }),
              });
        concurrentStatus = concurrent.status;
        return withNotesWriteLock(write);
      };

      const result = await remove();
      if (action === 'delete') {
        expect(concurrentStatus).toBe(204);
        expect(result.status).toBe(204);
        expect((await app.request(url)).status).toBe(404);
      } else {
        expect(concurrentStatus).toBe(200);
        expect((await app.request(url)).status).toBe(200);
        expect(result.status).toBe(409);
        expect(await result.json()).toMatchObject({ error: { code: 'REVISION_CONFLICT' } });
      }
    },
  );

  it('creates, reads, updates, and deletes a Public Mode note while storing only ciphertext in DB', async () => {
    const logs: SafeOperationalLogEntry[] = [];
    const { app } = buildTestServer({ logSink: (entry) => logs.push(entry) });
    const mgmt = await generateManagementToken();

    // GET on nonexistent slug must return 404 and NOT create/reserve anything
    const missingRes = await app.request('/api/v1/notes/public-demo');
    expect(missingRes.status).toBe(404);

    // Create Public Mode note
    const createRes = await app.request('/api/v1/notes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        slug: 'Public-Demo',
        encryptionMode: 'public',
        expiresIn: '30d',
        managementTokenHash: mgmt.tokenHash,
        payload: SAMPLE_PAYLOAD,
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      id: string;
      slug: string;
      revision: number;
      encryptionMode: string;
    };
    expect(created.slug).toBe('public-demo');
    expect(created.revision).toBe(1);
    expect(created.encryptionMode).toBe('public');

    // Verify DB does NOT contain plaintext anywhere in raw BYTEA ciphertext column
    const rawDbRes = await pg.client.query<{ ciphertext: Uint8Array; key_version: number }>(
      'SELECT ciphertext, key_version FROM notes WHERE slug = $1',
      ['public-demo'],
    );
    expect(rawDbRes.rows).toHaveLength(1);
    const rawCiphertextStr = new TextDecoder('utf-8', { fatal: false }).decode(
      rawDbRes.rows[0]!.ciphertext,
    );
    expect(rawCiphertextStr).not.toContain('Secret plaintext');
    expect(rawCiphertextStr).not.toContain('Integration Test Note');
    expect(rawDbRes.rows[0]!.key_version).toBe(1);

    // Read Public Mode note (case-insensitive URL)
    const getRes = await app.request('/api/v1/notes/PUBLIC-DEMO');
    expect(getRes.status).toBe(200);
    expect(getRes.headers.get('cache-control')).toBe('no-store, max-age=0');
    expect(getRes.headers.get('referrer-policy')).toBe('no-referrer');
    expect(getRes.headers.get('x-content-type-options')).toBe('nosniff');
    expect(getRes.headers.get('x-frame-options')).toBe('DENY');
    expect(getRes.headers.get('content-security-policy')).toContain(
      "script-src 'self' 'wasm-unsafe-eval'",
    );
    const fetched = (await getRes.json()) as { payload: NotePayload; revision: number };
    expect(fetched.payload).toEqual(SAMPLE_PAYLOAD);
    expect(fetched.revision).toBe(1);

    // Update without Authorization header -> 401
    const noAuthRes = await app.request('/api/v1/notes/public-demo', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        expectedRevision: 1,
        encryptionMode: 'public',
        payload: { ...SAMPLE_PAYLOAD, content: 'Edited content' },
      }),
    });
    expect(noAuthRes.status).toBe(401);

    // Update with wrong token -> 403
    const wrongMgmt = await generateManagementToken();
    const badAuthRes = await app.request('/api/v1/notes/public-demo', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${wrongMgmt.token}`,
      },
      body: JSON.stringify({
        expectedRevision: 1,
        encryptionMode: 'public',
        payload: { ...SAMPLE_PAYLOAD, content: 'Edited content' },
      }),
    });
    expect(badAuthRes.status).toBe(403);

    // Update with valid management token -> 200 & revision 2
    const updateRes = await app.request('/api/v1/notes/public-demo', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${mgmt.token}`,
      },
      body: JSON.stringify({
        expectedRevision: 1,
        encryptionMode: 'public',
        payload: { ...SAMPLE_PAYLOAD, content: 'Updated public note body' },
      }),
    });
    expect(updateRes.status).toBe(200);
    const updated = (await updateRes.json()) as { revision: number };
    expect(updated.revision).toBe(2);

    // Stale revision conflict -> 409 REVISION_CONFLICT
    const conflictRes = await app.request('/api/v1/notes/public-demo', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${mgmt.token}`,
      },
      body: JSON.stringify({
        expectedRevision: 1,
        encryptionMode: 'public',
        payload: { ...SAMPLE_PAYLOAD, content: 'Stale overwrite attempt' },
      }),
    });
    expect(conflictRes.status).toBe(409);
    const conflictBody = (await conflictRes.json()) as { error: { code: string } };
    expect(conflictBody.error.code).toBe('REVISION_CONFLICT');

    // Delete with valid token -> 204
    const delRes = await app.request('/api/v1/notes/public-demo', {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${mgmt.token}` },
    });
    expect(delRes.status).toBe(204);

    // Idempotent retry DELETE by same owner -> 204
    const delRetryRes = await app.request('/api/v1/notes/public-demo', {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${mgmt.token}` },
    });
    expect(delRetryRes.status).toBe(204);

    // Unauthorized DELETE on deleted slug -> 404 (no leak)
    const delBadRetry = await app.request('/api/v1/notes/public-demo', {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${wrongMgmt.token}` },
    });
    expect(delBadRetry.status).toBe(404);

    // Tombstone blocks immediate slug reuse -> 409 SLUG_UNAVAILABLE
    const reuseRes = await app.request('/api/v1/notes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        slug: 'public-demo',
        encryptionMode: 'public',
        expiresIn: '7d',
        managementTokenHash: wrongMgmt.tokenHash,
        payload: SAMPLE_PAYLOAD,
      }),
    });
    expect(reuseRes.status).toBe(409);
    const reuseBody = (await reuseRes.json()) as { error: { code: string } };
    expect(reuseBody.error.code).toBe('SLUG_UNAVAILABLE');

    // Operational logs must never contain plaintext, tokens, or concrete slugs
    const serializedLogs = JSON.stringify(logs);
    expect(serializedLogs).not.toContain('Secret plaintext');
    expect(serializedLogs).not.toContain(mgmt.token);
    expect(serializedLogs).not.toContain('public-demo');
  });

  it('supports Key Mode & Password Mode end-to-end, rejects nonce reuse, and supports token rotation', async () => {
    const { app } = buildTestServer();
    const noteId = generateUuidV4();
    const slug = 'key-encrypted-note';
    const mgmt1 = await generateManagementToken();

    const encrypted = await encryptKeyModeNote({
      noteId,
      slug,
      payload: SAMPLE_PAYLOAD,
    });

    const createRes = await app.request('/api/v1/notes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: noteId,
        slug,
        encryptionMode: 'key',
        cryptoVersion: 1,
        expiresIn: '30d',
        managementTokenHash: mgmt1.tokenHash,
        ciphertext: encrypted.ciphertext,
        nonce: encrypted.nonce,
      }),
    });
    expect(createRes.status).toBe(201);

    const getRes = await app.request(`/api/v1/notes/${slug}`);
    expect(getRes.status).toBe(200);
    const fetched = (await getRes.json()) as {
      id: string;
      slug: string;
      encryptionMode: 'key';
      cryptoVersion: 1;
      ciphertext: string;
      nonce: string;
      revision: number;
    };

    const decrypted = await decryptKeyModeNote({
      noteId: fetched.id,
      slug: fetched.slug,
      cryptoVersion: fetched.cryptoVersion,
      ciphertext: fetched.ciphertext,
      nonce: fetched.nonce,
      key: encrypted.key,
    });
    expect(decrypted).toEqual(SAMPLE_PAYLOAD);

    // Reject reusing identical nonce on PUT
    const reuseNonceRes = await app.request(`/api/v1/notes/${slug}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${mgmt1.token}`,
      },
      body: JSON.stringify({
        expectedRevision: 1,
        encryptionMode: 'key',
        cryptoVersion: 1,
        ciphertext: encrypted.ciphertext,
        nonce: encrypted.nonce,
      }),
    });
    expect(reuseNonceRes.status).toBe(400);
    const reuseNonceBody = (await reuseNonceRes.json()) as { error: { code: string } };
    expect(reuseNonceBody.error.code).toBe('NONCE_REUSED');

    // Explicit encryption mode conversion: Key Mode -> Password Mode
    const pwEncrypted = await encryptPasswordModeNote({
      noteId,
      slug,
      payload: { ...SAMPLE_PAYLOAD, title: 'Converted to Password' },
      password: 'strong-test-passphrase',
      kdfParams: { ...ARGON2ID_V1_DEFAULT, memoryKiB: 19_456, iterations: 2 },
    });

    const convertRes = await app.request(`/api/v1/notes/${slug}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${mgmt1.token}`,
      },
      body: JSON.stringify({
        expectedRevision: 1,
        encryptionMode: 'password',
        cryptoVersion: 1,
        ciphertext: pwEncrypted.ciphertext,
        nonce: pwEncrypted.nonce,
        salt: pwEncrypted.salt,
        kdfParams: pwEncrypted.kdfParams,
      }),
    });
    expect(convertRes.status).toBe(200);

    const getPwRes = await app.request(`/api/v1/notes/${slug}`);
    const fetchedPw = (await getPwRes.json()) as {
      id: string;
      slug: string;
      encryptionMode: 'password';
      cryptoVersion: 1;
      ciphertext: string;
      nonce: string;
      salt: string;
      kdfParams: typeof pwEncrypted.kdfParams;
      revision: number;
    };
    expect(fetchedPw.encryptionMode).toBe('password');
    const decryptedPw = await decryptPasswordModeNote({
      noteId: fetchedPw.id,
      slug: fetchedPw.slug,
      cryptoVersion: fetchedPw.cryptoVersion,
      ciphertext: fetchedPw.ciphertext,
      nonce: fetchedPw.nonce,
      salt: fetchedPw.salt,
      kdfParams: fetchedPw.kdfParams,
      password: 'strong-test-passphrase',
    });
    expect(decryptedPw.title).toBe('Converted to Password');

    // Rotate management token
    const mgmt2 = await generateManagementToken();
    const rotateRes = await app.request(`/api/v1/notes/${slug}/token/rotate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${mgmt1.token}`,
      },
      body: JSON.stringify({
        expectedRevision: 2,
        newManagementTokenHash: mgmt2.tokenHash,
      }),
    });
    expect(rotateRes.status).toBe(200);

    // Old token must fail immediately; new token succeeds for settings update
    const oldTokenSettings = await app.request(`/api/v1/notes/${slug}/settings`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${mgmt1.token}`,
      },
      body: JSON.stringify({ expectedRevision: 3, expiresIn: '7d' }),
    });
    expect(oldTokenSettings.status).toBe(403);

    const newTokenSettings = await app.request(`/api/v1/notes/${slug}/settings`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${mgmt2.token}`,
      },
      body: JSON.stringify({ expectedRevision: 3, expiresIn: '7d' }),
    });
    expect(newTokenSettings.status).toBe(200);
  });

  it('enforces atomic concurrent creation on the same slug (only one succeeds)', async () => {
    const { app } = buildTestServer();
    const tokens = await Promise.all([
      generateManagementToken(),
      generateManagementToken(),
      generateManagementToken(),
    ]);

    const responses = await Promise.all(
      tokens.map((t) =>
        app.request('/api/v1/notes', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            slug: 'race-slug-01',
            encryptionMode: 'public',
            expiresIn: '1d',
            managementTokenHash: t.tokenHash,
            payload: SAMPLE_PAYLOAD,
          }),
        }),
      ),
    );

    const statuses = responses.map((r) => r.status).sort();
    expect(statuses).toEqual([201, 409, 409]);
  });

  it('blocks access immediately on expiration and purges expired notes via Cron cleanup', async () => {
    const { app, notesService } = buildTestServer();
    const mgmt = await generateManagementToken();

    const createRes = await app.request('/api/v1/notes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        slug: 'expiring-note',
        encryptionMode: 'public',
        expiresIn: '1h',
        managementTokenHash: mgmt.tokenHash,
        payload: SAMPLE_PAYLOAD,
      }),
    });
    expect(createRes.status).toBe(201);

    // Advance clock 2 hours past expiration (before Cron runs!)
    currentNow = new Date(currentNow.getTime() + 2 * 3600 * 1000);

    // Immediately unreadable even before Cron purges DB row
    const expiredGet = await app.request('/api/v1/notes/expiring-note');
    expect(expiredGet.status).toBe(404);

    // Cron purges expired row and records tombstone
    const purgeResult = await notesService.purgeExpiredNotes(100);
    expect(purgeResult.purgedNotes).toBe(1);

    // Reuse blocked during 30-day tombstone window
    const blockedReuse = await app.request('/api/v1/notes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        slug: 'expiring-note',
        encryptionMode: 'public',
        expiresIn: '1d',
        managementTokenHash: mgmt.tokenHash,
        payload: SAMPLE_PAYLOAD,
      }),
    });
    expect(blockedReuse.status).toBe(409);

    // Advance clock 35 days past expiration -> Cron prunes tombstone -> slug becomes reusable!
    currentNow = new Date(currentNow.getTime() + 35 * 86_400 * 1000);
    const pruneResult = await notesService.purgeExpiredNotes(100);
    expect(pruneResult.prunedTombstones).toBe(1);

    const allowedReuse = await app.request('/api/v1/notes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        slug: 'expiring-note',
        encryptionMode: 'public',
        expiresIn: '1d',
        managementTokenHash: mgmt.tokenHash,
        payload: SAMPLE_PAYLOAD,
      }),
    });
    expect(allowedReuse.status).toBe(201);
  });

  it('rotates Public Mode server encryption keys cleanly from v1 to v2', async () => {
    const mgmt = await generateManagementToken();

    // Create note using Key v1
    const serverV1 = buildTestServer({ keys: `1:${KEY_V1}`, activeKeyVersion: '1' });
    const createRes = await serverV1.app.request('/api/v1/notes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        slug: 'rotate-public-key',
        encryptionMode: 'public',
        expiresIn: '30d',
        managementTokenHash: mgmt.tokenHash,
        payload: SAMPLE_PAYLOAD,
      }),
    });
    expect(createRes.status).toBe(201);

    // Deploy dual keyring (v1 + v2 active) and re-encrypt v1 batch to v2
    const serverDual = buildTestServer({
      keys: `1:${KEY_V1},2:${KEY_V2}`,
      activeKeyVersion: '2',
    });
    const rotateResult = await serverDual.notesService.reencryptPublicNotesBatch(1, 50);
    expect(rotateResult).toEqual({ rotatedCount: 1, activeKeyVersion: 2 });

    // Retire Key v1 completely -> note must still decrypt with Key v2 only!
    const serverV2Only = buildTestServer({ keys: `2:${KEY_V2}`, activeKeyVersion: '2' });
    const getRes = await serverV2Only.app.request('/api/v1/notes/rotate-public-key');
    expect(getRes.status).toBe(200);
    const body = (await getRes.json()) as { payload: NotePayload };
    expect(body.payload).toEqual(SAMPLE_PAYLOAD);
  });

  it('enforces rate limits, body limits, CORS, emergency read-only, capacity guard, reports, and SQLi defense', async () => {
    const { app, notesService } = buildTestServer({
      rateLimitPerHour: '2',
      allowedOrigin: 'https://scripta.example.com',
    });
    const mgmt = await generateManagementToken();

    // Disallowed cross-origin request -> 403
    const badCors = await app.request('/api/v1/health', {
      headers: { Origin: 'https://evil.example.net' },
    });
    expect(badCors.status).toBe(403);

    // Allowed origin passes
    const goodCors = await app.request('/api/v1/health', {
      headers: { Origin: 'https://scripta.example.com' },
    });
    expect(goodCors.status).toBe(200);
    expect(goodCors.headers.get('access-control-allow-origin')).toBe('https://scripta.example.com');

    // Oversized body (> 400 KiB) -> 413
    const hugeBody = JSON.stringify({
      slug: 'oversized-note',
      encryptionMode: 'public',
      expiresIn: '1d',
      managementTokenHash: mgmt.tokenHash,
      payload: {
        version: 1,
        title: 'Big',
        format: 'plain',
        content: 'x'.repeat(MAX_REQUEST_BODY_BYTES + 1024),
      },
    });
    const tooBigRes = await app.request('/api/v1/notes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: hugeBody,
    });
    expect(tooBigRes.status).toBe(413);

    // SQL injection attempt in slug -> rejected 400
    const sqliRes = await app.request(
      `/api/v1/notes/${encodeURIComponent("abc' OR '1'='1'; DROP TABLE notes;--")}`,
    );
    expect(sqliRes.status).toBe(400);

    // Rate limiting: 2 creates succeed, 3rd returns 429
    for (const slug of ['rate-a', 'rate-b']) {
      const res = await app.request('/api/v1/notes', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'cf-connecting-ip': '203.0.113.10',
        },
        body: JSON.stringify({
          slug,
          encryptionMode: 'public',
          expiresIn: '1d',
          managementTokenHash: mgmt.tokenHash,
          payload: SAMPLE_PAYLOAD,
        }),
      });
      expect(res.status).toBe(201);
    }
    const rateLimited = await app.request('/api/v1/notes', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'cf-connecting-ip': '203.0.113.10',
      },
      body: JSON.stringify({
        slug: 'rate-c',
        encryptionMode: 'public',
        expiresIn: '1d',
        managementTokenHash: mgmt.tokenHash,
        payload: SAMPLE_PAYLOAD,
      }),
    });
    expect(rateLimited.status).toBe(429);

    // Abuse report returns 202 without enumerating note existence
    const reportExisting = await app.request('/api/v1/reports', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        slug: 'rate-a',
        reason: 'phishing',
        details: "SQLi test '; DROP TABLE abuse_reports;--",
      }),
    });
    expect(reportExisting.status).toBe(202);

    const reportNonexistent = await app.request('/api/v1/reports', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        slug: 'does-not-exist-99',
        reason: 'spam',
      }),
    });
    expect(reportNonexistent.status).toBe(202);

    // Operator takedown removes note and locks slug
    const removed = await notesService.removeNoteByOperator('rate-a');
    expect(removed.removed).toBe(true);
    expect((await app.request('/api/v1/notes/rate-a')).status).toBe(404);

    // Emergency read-only mode blocks writes with 503 while allowing reads
    const readOnlyServer = buildTestServer({ emergencyReadOnly: 'true' });
    const roCreate = await readOnlyServer.app.request('/api/v1/notes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        slug: 'ro-note',
        encryptionMode: 'public',
        expiresIn: '1d',
        managementTokenHash: mgmt.tokenHash,
        payload: SAMPLE_PAYLOAD,
      }),
    });
    expect(roCreate.status).toBe(503);
    expect((await readOnlyServer.app.request('/api/v1/notes/rate-b')).status).toBe(200);

    // Storage capacity guard blocks creation when active count reaches max
    const capServer = buildTestServer({ maxNotes: '1' });
    const capRes = await capServer.app.request('/api/v1/notes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: generateUuidV4(),
        slug: 'over-cap-note',
        encryptionMode: 'key',
        cryptoVersion: 1,
        expiresIn: '1d',
        managementTokenHash: mgmt.tokenHash,
        ciphertext: encodeBase64Url(new Uint8Array(32)),
        nonce: encodeBase64Url(generateNonce()),
      }),
    });
    expect(capRes.status).toBe(503);
  });
});
