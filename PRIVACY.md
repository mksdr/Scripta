# Privacy Policy

Scripta is built to minimize data collection and protect user privacy by design.

## What Scripta Never Collects or Uses

- No user accounts, email addresses, usernames, or OAuth identifiers
- No Google Analytics, telemetry SDKs, advertising networks, or third-party trackers
- No tracking cookies (only the non-sensitive Light/Dark/System UI theme preference is saved in `localStorage`)
- No browser fingerprinting or behavioral analytics
- No public note directories, public view counters, or search-engine indexing of user notes. Production allows indexing of the home and official About, Privacy, Security, and Terms pages. User notes, API responses, the Report page, and all Staging responses carry `X-Robots-Tag: noindex, nofollow`. Staging blocks all crawling in `robots.txt`.
- No external webfonts or third-party CDN dependencies

## Protection Scope by Mode

| Mode                   | Server Access to Plaintext                                                  | Database Contents                                                                                                        |
| :--------------------- | :-------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------- |
| **Key Mode (Default)** | None (encrypted in browser before upload; `#key=...` never sent over HTTP)  | AES-256-GCM ciphertext, 96-bit nonce, SHA-256 management token hash, timestamps                                          |
| **Password Mode**      | None (encrypted in browser using Argon2id + AES-256-GCM)                    | AES-256-GCM ciphertext, 96-bit nonce, 128-bit salt, Argon2id params, SHA-256 management token hash, timestamps           |
| **Public Mode**        | Transient in-memory handling only to encrypt/decrypt at rest (never logged) | AES-256-GCM ciphertext encrypted with Workers Secrets key, nonce, key version, SHA-256 management token hash, timestamps |

> Search-engine indexing controls (`robots.txt`, `noindex`) are a privacy courtesy and **never** replace cryptographic access control.

## Operational Logging Policy

Operational logs record only minimal non-sensitive metadata (timestamp, HTTP method, parameterized route template such as `/api/v1/notes/:slug`, status code, and latency). Logs strictly exclude:

- Note plaintext, titles, or ciphertext
- Concrete note slugs
- Passwords, decryption keys, management tokens, and `Authorization` headers
- Request and response bodies
- Raw client IP addresses

## IP Address Handling for Abuse Prevention

To prevent spam and storage exhaustion without requiring accounts or CAPTCHAs, client IP addresses (from Cloudflare's `CF-Connecting-IP` header) are evaluated transiently by Cloudflare Workers Rate Limiting and ephemeral in-memory isolate rate-limit counters.

- **Purpose**: Enforce per-IP creation and report quotas (e.g., 10 notes/hour/IP).
- **Retention**: Ephemeral in-memory windows (at most 1 hour) or Cloudflare edge 60-second counters; raw IP addresses are **never** written to PostgreSQL (`notes`, `slug_tombstones`, or `abuse_reports`) and never emitted to application logs.

## Expiration, Deletion, and Backups

- Expired notes become immediately inaccessible at `expires_at` and are permanently removed from the `notes` table in batches by scheduled Cloudflare Cron Triggers.
- Deleting a note via Management Token removes the row immediately and records a temporary slug tombstone (default 30 days) to prevent link hijacking.
- **Backup Honesty**: Deleting a row in PostgreSQL removes it from live queries, but database provider point-in-time recovery (PITR) or backup snapshots may retain encrypted ciphertext until those retention windows naturally expire. For Key Mode and Password Mode notes, any historical snapshot contains only authenticated ciphertext without decryption keys.
