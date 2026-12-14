# REST API Reference (`/api/v1`)

All endpoints are served from the same origin as the frontend under `/api/v1`. Every `/api/*` response includes `Cache-Control: no-store, max-age=0`, `Pragma: no-cache`, `X-Robots-Tag: noindex, nofollow`, and full security headers.

A machine-readable [OpenAPI document](https://scripta.mksdr.bid/openapi.json) describes the v1 note operations. Update it alongside changes to the note routes or shared schemas.

All request and response payloads are validated with Zod schemas defined in [packages/protocol/src/api.ts](../packages/protocol/src/api.ts).

## Common Conventions

- **Content-Type**: `application/json` required on all `POST`, `PUT`, and `PATCH` requests.
- **Request Body Limit**: Maximum `409,600` bytes (400 KiB) enforced before JSON parsing (`413 PAYLOAD_TOO_LARGE`).
- **Binary Encoding**: All binary fields (`ciphertext`, `nonce`, `salt`, `managementTokenHash`) are transmitted as **unpadded RFC 4648 Section 5 Base64URL** strings and stored as PostgreSQL `BYTEA`.
- **Management Token Auth**: Sent ONLY on `PUT`, `DELETE`, `PATCH /settings`, and `POST /token/rotate` via:
  ```http
  Authorization: Bearer <43-char-Base64URL-256-bit-token>
  ```
- **Error Response Envelope**:
  ```json
  {
    "error": {
      "code": "REVISION_CONFLICT",
      "message": "The note was updated by another request. Reload and retry."
    }
  }
  ```

## Endpoints

### `GET /api/v1/health`

Returns database connectivity and maintenance state.

- **200 OK** (or **503 Service Unavailable** if DB unreachable):
  ```json
  {
    "status": "ok",
    "database": "ok",
    "readOnly": false,
    "timestamp": "2026-12-13T12:00:00.000Z"
  }
  ```

### `GET /api/v1/notes/:slug`

Retrieves an unexpired note. Never creates a note or reserves a slug.

- **200 OK (Public Mode)**:
  ```json
  {
    "id": "550e8400-e29b-41d4-a716-446655440000",
    "slug": "example",
    "encryptionMode": "public",
    "cryptoVersion": 1,
    "revision": 1,
    "createdAt": "2026-12-13T12:00:00.000Z",
    "updatedAt": "2026-12-13T12:00:00.000Z",
    "expiresAt": "2027-01-12T12:00:00.000Z",
    "payload": {
      "version": 1,
      "title": "Example",
      "format": "plain",
      "content": "Hello"
    }
  }
  ```
- **200 OK (Key Mode)**: returns `ciphertext` and `nonce` (Base64URL); no plaintext.
- **200 OK (Password Mode)**: returns `ciphertext`, `nonce`, `salt`, and `kdfParams`; no plaintext.
- **400 Bad Request**: `INVALID_SLUG` or `RESERVED_SLUG`.
- **404 Not Found**: `NOTE_NOT_FOUND` (non-existent or expired).

### `POST /api/v1/notes`

Creates a new note atomically. Rate-limited (default 10 notes/hour/IP).

- **Request (Key Mode)**:
  ```json
  {
    "id": "550e8400-e29b-41d4-a716-446655440000",
    "slug": "my-private-note",
    "encryptionMode": "key",
    "cryptoVersion": 1,
    "expiresIn": "30d",
    "managementTokenHash": "<43-char Base64URL SHA-256>",
    "ciphertext": "<Base64URL ciphertext||tag>",
    "nonce": "<16-char Base64URL 12-byte nonce>"
  }
  ```
- **Request (Password Mode)**: same as Key Mode plus `salt` (16 bytes Base64URL) and `kdfParams`.
- **Request (Public Mode)**: `id` and `slug` optional; includes `payload` instead of `ciphertext`/`nonce`.
- **Responses**:
  - **201 Created**: `{ id, slug, encryptionMode, cryptoVersion, revision: 1, createdAt, updatedAt, expiresAt }`
  - **400 Bad Request**: validation error (`INVALID_REQUEST`, `INVALID_SLUG`, `RESERVED_SLUG`)
  - **409 Conflict**: `SLUG_TAKEN` (active note exists) or `SLUG_UNAVAILABLE` (tombstone cooldown active)
  - **413 Payload Too Large**: `PAYLOAD_TOO_LARGE`
  - **429 Too Many Requests**: `RATE_LIMITED` (includes `Retry-After` header)
  - **503 Service Unavailable**: `SERVICE_UNAVAILABLE` (emergency read-only) or `STORAGE_LIMIT_REACHED`

### `PUT /api/v1/notes/:slug`

Updates note content and/or converts encryption mode atomically with optimistic concurrency control.

- **Headers**: `Authorization: Bearer <MANAGEMENT_TOKEN>`
- **Body**: Discriminated by `encryptionMode`, always includes `expectedRevision` (integer >= 1) and optional `expiresIn`. Client-encrypted updates MUST provide a fresh `nonce` distinct from the stored nonce (`400 NONCE_REUSED` otherwise).
- **Responses**: `200 OK` (with `revision: expectedRevision + 1`), `400`, `401 UNAUTHORIZED`, `403 FORBIDDEN`, `404 NOTE_NOT_FOUND`, `409 REVISION_CONFLICT`, `503`.

### `DELETE /api/v1/notes/:slug`

Immediately deletes the note and records a reuse-cooldown tombstone atomically. **Idempotent** for authorized owners retrying with the valid token during the tombstone window.

- **Headers**: `Authorization: Bearer <MANAGEMENT_TOKEN>`
- **Responses**: `204 No Content`, `401`, `403`, `404`, `409 REVISION_CONFLICT`.
- If another request rotates the management token after authorization but before deletion, the server returns `409`. Reload the note and retry with the current token.

### `PATCH /api/v1/notes/:slug/settings`

Updates expiration period (capped at max 365-day retention) and increments `revision`.

- **Headers**: `Authorization: Bearer <MANAGEMENT_TOKEN>`
- **Body**: `{ "expectedRevision": 1, "expiresIn": "7d" }`
- **Responses**: `200 OK`, `400`, `401`, `403`, `404`, `409 REVISION_CONFLICT`.

### `POST /api/v1/notes/:slug/token/rotate`

Replaces `management_token_hash` atomically, immediately invalidating the previous management token.

- **Headers**: `Authorization: Bearer <CURRENT_MANAGEMENT_TOKEN>`
- **Body**: `{ "expectedRevision": 1, "newManagementTokenHash": "<Base64URL SHA-256>" }`
- **Responses**: `200 OK`, `400`, `401`, `403`, `404`, `409 REVISION_CONFLICT`.

### `POST /api/v1/reports`

Submits an abuse report without disclosing whether the target slug exists. Rate-limited (5/hour/IP).

- **Body**: `{ "slug": "target-slug", "reason": "phishing", "details": "optional context" }`
- **Responses**: `202 Accepted` `{ id, status: "received", createdAt }`, `400`, `429`.
