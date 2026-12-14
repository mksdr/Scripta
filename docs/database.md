# Database Design & Lifecycle

Scripta uses **Neon PostgreSQL** managed through **Drizzle ORM** with tracked SQL migrations in [apps/api/migrations/](../apps/api/migrations/).

## Tables

### `notes`

Stores encrypted note ciphertext and minimal operational metadata. Plaintext titles and bodies are **never** stored in separate columns.

| Column                  | Type          | Nullable | Constraints / Notes                                                                      |
| :---------------------- | :------------ | :------- | :--------------------------------------------------------------------------------------- |
| `id`                    | `UUID`        | No       | `PRIMARY KEY` (bound in AAD)                                                             |
| `slug`                  | `VARCHAR(64)` | No       | `UNIQUE`, `CHECK (slug ~ '^[a-z0-9_-]{3,64}$')`                                          |
| `ciphertext`            | `BYTEA`       | No       | AES-256-GCM `ciphertext \|\| tag`, `CHECK (octet_length BETWEEN 16 AND 266256)`          |
| `nonce`                 | `BYTEA`       | No       | 96-bit CSPRNG nonce, `CHECK (octet_length = 12)`                                         |
| `salt`                  | `BYTEA`       | Yes      | 128-bit Argon2id salt (Password Mode only), `CHECK (salt IS NULL OR octet_length >= 16)` |
| `encryption_mode`       | `SMALLINT`    | No       | `1` = Public, `2` = Password, `3` = Key                                                  |
| `crypto_version`        | `SMALLINT`    | No       | Protocol version (`>= 1`)                                                                |
| `key_version`           | `SMALLINT`    | Yes      | Server key version (Public Mode only, `>= 1`)                                            |
| `kdf_params`            | `JSONB`       | Yes      | Argon2id parameters (Password Mode only)                                                 |
| `management_token_hash` | `BYTEA`       | No       | SHA-256 hash of 256-bit Management Token, `CHECK (octet_length = 32)`                    |
| `revision`              | `BIGINT`      | No       | Starts at `1`, monotonically incremented for optimistic concurrency                      |
| `created_at`            | `TIMESTAMPTZ` | No       | Default `NOW()`                                                                          |
| `updated_at`            | `TIMESTAMPTZ` | No       | Default `NOW()`                                                                          |
| `expires_at`            | `TIMESTAMPTZ` | No       | `CHECK (expires_at > created_at)`                                                        |

#### Mode-Specific Database Invariant (`chk_notes_mode_fields`)

Enforced directly by PostgreSQL `CHECK` constraint AND Zod validation:

- `encryption_mode = 1` (Public): `key_version IS NOT NULL`, `salt IS NULL`, `kdf_params IS NULL`
- `encryption_mode = 2` (Password): `key_version IS NULL`, `salt IS NOT NULL`, `kdf_params IS NOT NULL`
- `encryption_mode = 3` (Key): `key_version IS NULL`, `salt IS NULL`, `kdf_params IS NULL`

#### Indexes

- `notes_slug_unique`: Unique B-tree index on `(slug)` for O(log n) lookups and atomic conflict prevention
- `idx_notes_expires_at`: B-tree index on `(expires_at)` for fast Cron batch expiration cleanup
- `idx_notes_public_key_version`: Composite index on `(encryption_mode, key_version)` for server key rotation batches

### `slug_tombstones`

Mitigates **link-hijacking** where an expired or deleted share link would otherwise silently point to a newly created attacker note at the same slug.

| Column               | Type          | Nullable | Notes                                                                                                                         |
| :------------------- | :------------ | :------- | :---------------------------------------------------------------------------------------------------------------------------- |
| `slug`               | `VARCHAR(64)` | No       | `PRIMARY KEY`                                                                                                                 |
| `reason`             | `VARCHAR(16)` | No       | `'deleted' \| 'expired' \| 'removed'`                                                                                         |
| `deleted_token_hash` | `BYTEA`       | Yes      | Populated ONLY for `reason = 'deleted'` to support idempotent authorized `DELETE` retries (`204`); pruned on tombstone expiry |
| `created_at`         | `TIMESTAMPTZ` | No       | Default `NOW()`                                                                                                               |
| `reusable_after`     | `TIMESTAMPTZ` | No       | Default `30` days after delete/expiry (`365` days for operator abuse takedowns)                                               |

### `abuse_reports`

Minimal queue for operator moderation without tracking reporter IP addresses.

| Column       | Type          | Nullable | Notes                                                           |
| :----------- | :------------ | :------- | :-------------------------------------------------------------- |
| `id`         | `UUID`        | No       | `PRIMARY KEY`                                                   |
| `slug`       | `VARCHAR(64)` | No       | Reported slug (indexed)                                         |
| `reason`     | `VARCHAR(32)` | No       | `malware \| phishing \| illegal \| harassment \| spam \| other` |
| `details`    | `TEXT`        | Yes      | Optional plain-text context (max 2,000 chars)                   |
| `status`     | `VARCHAR(16)` | No       | `'open' \| 'reviewed' \| 'actioned' \| 'dismissed'`             |
| `created_at` | `TIMESTAMPTZ` | No       | Default `NOW()`                                                 |

## Migration Workflow

Schema source: [apps/api/src/db/schema.ts](../apps/api/src/db/schema.ts)  
Generated SQL migrations: [apps/api/migrations/](../apps/api/migrations/)

```bash
# Generate a new SQL migration after changing schema.ts
pnpm db:generate

# Apply migrations to DATABASE_URL (staging / production)
DATABASE_URL="postgresql://..." pnpm db:migrate
```

Always commit generated SQL migration files and `apps/api/migrations/meta/` to Git so CI and production share identical deterministic schemas.

## Expiration, Deletion & Backup Honesty

- **Immediate expiry enforcement**: Every read and mutation query requires `expires_at > NOW()`, so expired notes are inaccessible the instant they expire—even before Cron runs.
- **Batch purging**: Cloudflare Cron Trigger (`*/15 * * * *`) invokes `NotesService.purgeExpiredNotes(500)`, atomically deleting expired rows, recording `'expired'` tombstones, and deleting tombstones past `reusable_after`.
- **Backup & PITR retention**: Removing a row from Neon PostgreSQL immediately removes it from live queries, but Neon's Point-in-Time Recovery (PITR) history retains historical storage blocks until the configured retention window rolls off (e.g., 24 hours on Neon Free tier). Client-encrypted notes remain authenticated ciphertext in all backups.
