# Operations & Incident Runbook

## 1. Health Monitoring

Poll `GET /api/v1/health`:

- `200 OK` with `{"status":"ok","database":"ok","readOnly":false}` indicates normal operation.
- `503 Service Unavailable` with `{"status":"degraded","database":"error"}` indicates Neon connectivity failure.

## 2. Privacy-Preserving Logging

Operational logging (`apps/api/src/middleware/safe-logger.ts`) is strictly limited to:

- `timestamp`, `method`, parameterized `route` (e.g. `/api/v1/notes/:slug`), `status`, `durationMs`.
- Concrete slugs, request/response bodies, plaintext, ciphertext, passwords, decryption keys, management tokens, `Authorization` headers, and raw client IPs are **never logged**.

## 3. Emergency Read-Only Kill Switch & Storage Exhaustion

If automated abuse or unexpected traffic threatens Neon storage limits:

1. Enable emergency read-only mode immediately:
   - Set `EMERGENCY_READ_ONLY="true"` in `wrangler.jsonc` (or Cloudflare Dashboard -> Worker Settings -> Variables) and deploy.
   - Effect: `POST /api/v1/notes`, `PUT /api/v1/notes/:slug`, `PATCH /settings`, and `POST /token/rotate` immediately return `503 SERVICE_UNAVAILABLE`, while `GET` (reading) and `DELETE` (user self-deletion) remain operational.
2. Automatic storage safety guards:
   - Before inserting any note, `NotesService` verifies active note count `< MAX_TOTAL_ACTIVE_NOTES` (default `100,000`) and active ciphertext bytes `< MAX_TOTAL_STORAGE_BYTES` (default `400 MiB`). Exceeding either returns `503 STORAGE_LIMIT_REACHED`.

## 4. Rate Limiting Behavior in Distributed Edge Environments

- `apps/api/wrangler.jsonc` configures Cloudflare Workers native Rate Limiting bindings (`NOTE_CREATE_LIMITER`, `API_READ_LIMITER`, `REPORT_LIMITER`) with a 60-second edge period, layered with an isolate sliding-window hourly cap (`10 notes/hour/IP` default).
- **Distributed Caveat**: Cloudflare Workers rate limiting counters are per-edge-location and isolate memory is ephemeral; they do not enforce a strict global serialized quota across all PoPs worldwide. If large-scale distributed abuse occurs, layer Cloudflare WAF Rate Limiting Rules at the zone level without introducing third-party tracking scripts.

## 5. Public Mode Server Encryption Key Rotation Procedure

Applies to **Public Mode notes only** (Key Mode and Password Mode notes are encrypted client-side and unaffected by server keys).

1. **Generate new key (`version N+1`)**:
   ```bash
   node -e "console.log(Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url'))"
   ```
2. **Deploy dual-key configuration**:
   - Update Workers Secret `PUBLIC_ENCRYPTION_KEYS` to `"1:<OLD_KEY>,2:<NEW_KEY>"`.
   - Update `PUBLIC_ENCRYPTION_ACTIVE_KEY_VERSION` to `"2"` and deploy.
   - New and edited Public notes now encrypt with version `2`; existing version `1` notes remain readable.
3. **Re-encrypt remaining version `1` notes in batches**:
   - Run an operator script invoking `NotesService.reencryptPublicNotesBatch(1, 100)` against the target `DATABASE_URL` until `rotatedCount === 0`.
   - Verify via SQL: `SELECT count(*) FROM notes WHERE encryption_mode = 1 AND key_version = 1;` returns `0`.
4. **Retire old key**:
   - Update Workers Secret `PUBLIC_ENCRYPTION_KEYS` to `"2:<NEW_KEY>"` and deploy.
5. **Compromised Key Recovery**:
   - Immediately rotate to version `N+1`, re-encrypt all active Public notes, remove the compromised key, and treat any previously captured Public note ciphertexts encrypted under the compromised key as exposed (Key Mode and Password Mode notes remain unaffected).

## 6. Abuse Report Handling & Account-Free Takedown Procedure

Because Scripta has no user accounts and never provides backdoors or server-side decryption for Key/Password Mode notes:

1. Operators inspect open reports directly in PostgreSQL:
   ```sql
   SELECT id, slug, reason, details, created_at
   FROM abuse_reports
   WHERE status = 'open'
   ORDER BY created_at ASC
   LIMIT 50;
   ```
2. If a reported note violates the Terms of Service, remove it using `NotesService.removeNoteByOperator(slug, 365)` (or run the equivalent atomic SQL deleting from `notes` and inserting a 365-day `'removed'` row in `slug_tombstones`), then mark the report `status = 'actioned'`.
3. Never attempt to brute-force or build bypass tooling for client-encrypted notes.

## 7. Cron Cleanup Monitoring

Cloudflare Cron Trigger (`*/15 * * * *`) executes `runScheduledCleanup` (`apps/api/src/scheduled.ts`), purging up to 5,000 expired notes per invocation (10 batches × 500) and pruning expired tombstones. Monitor Cron execution status in the Cloudflare Dashboard -> Workers -> Logs / Triggers.
