# Encryption Architecture

Encryption is the core foundation of Scripta—not an optional add-on. Every note body stored in PostgreSQL is authenticated ciphertext.

For exact byte-level serialization, binary AAD layouts, and reproducible test vectors for independent implementations, see [docs/encryption-format.md](encryption-format.md).

## 1. Encryption Modes

### Key Mode (Default — End-to-End Encrypted)

- **Key generation**: Browser generates a cryptographically secure 256-bit random key via `crypto.getRandomValues(new Uint8Array(32))`.
- **Cipher**: AES-256-GCM with a freshly generated 96-bit nonce and 128-bit authentication tag.
- **Key delivery**: Shared via URL fragment `https://host/<slug>#key=<BASE64URL_KEY>`. Because RFC 3986 URL fragments are never included in HTTP requests, the server never receives the decryption key.
- **Fragment scrubbing**: Upon page load, Scripta parses `#key=...` into React memory state only (never `localStorage`) and removes the fragment from the address bar via `history.replaceState`.

### Password Mode (End-to-End Encrypted)

- **Key derivation**: Browser runs **Argon2id** (`hash-wasm` WebAssembly) inside a dedicated Web Worker with a freshly generated 128-bit random salt.
- **Cipher**: AES-256-GCM with the derived 256-bit key, a freshly generated 96-bit nonce, and binary AAD binding the exact KDF parameters and salt.
- **Zero-trust KDF parameter validation**: Before running Argon2id, the browser validates server-provided `kdfParams` strictly against protocol v1 bounds to prevent memory/CPU denial-of-service from a compromised server.
- **Memory hygiene**: Derived key byte arrays are zero-filled (`derivedKey.fill(0)`) in `finally` blocks after Web Crypto import.

### Public Mode (Server-Encrypted at Rest — NOT End-to-End Encrypted)

- **Scope**: Anyone with the URL can read the note. Scripta explicitly labels Public Mode in the UI as **Not End-to-End Encrypted**.
- **Purpose**: Defense-in-depth layer protecting stored data against database dumps or read-only PostgreSQL compromise.
- **Key management**: Versioned 256-bit AES keys are stored exclusively in Cloudflare Workers Secrets (`PUBLIC_ENCRYPTION_KEYS`), never in Neon PostgreSQL. Each row records `key_version`, which is also authenticated in AAD.

## 2. Argon2id Parameter Selection (RFC 9106 & OWASP Evaluation)

We evaluated RFC 9106 recommendations (`2 GiB / t=1 / p=4` for dedicated servers; `64 MiB / t=3 / p=4` for memory-constrained environments) alongside the OWASP Password Storage Cheat Sheet baselines (`19 MiB / t=2 / p=1` and `46 MiB / t=1 / p=1`).

### Browser WASM Constraints & Measured Benchmarks

- Multi-threaded WASM (`parallelism > 1`) requires `SharedArrayBuffer` with strict COOP/COEP cross-origin isolation and introduces browser compatibility issues; therefore `parallelism = 1` is selected for single-threaded Web Worker execution.
- Mobile browsers (notably iOS Safari) enforce tighter per-tab WASM linear memory ceilings, making `> 128 MiB` unreliable on older phones, whereas `64 MiB` stays safely within mobile budgets.
- **Measured Node/WASM runtime on `hash-wasm` (`packages/crypto/test/crypto.test.ts`)**:
  - `64 MiB (65,536 KiB), t=3, p=1`: **~634 ms** per derivation (~1.2–2.2 s estimated on mid-range mobile WASM)
  - `19 MiB (19,456 KiB), t=2, p=1`: **~115 ms** per derivation

### Selected Protocol v1 Default & Allowed Bounds

- **Default**: `algorithm = "argon2id"`, `memoryKiB = 65536` (64 MiB), `iterations = 3`, `parallelism = 1`, `hashLength = 32`, `salt = 16 bytes`.
- **Strict Client & Server Bounds (v1)**:
  - `memoryKiB`: `19456..65536` (19 MiB to 64 MiB)
  - `iterations`: `2..5`
  - `parallelism`: `1..4`
  - `memoryKiB * iterations <= 262144` (256 MiB-passes ceiling)
  - `hashLength === 32`

## 3. Ownership Separation (Management Token)

- A 256-bit random Management Token (`crypto.getRandomValues(32)`) is generated independently of the decryption key.
- Only `SHA-256(tokenRawBytes)` (32 bytes) is sent on note creation/rotation and stored in `notes.management_token_hash`.
- Privileged API requests (`PUT`, `DELETE`, `PATCH /settings`, `POST /token/rotate`) authenticate via `Authorization: Bearer <MANAGEMENT_TOKEN>`, verified with constant-time comparison (`crypto.subtle.timingSafeEqual` or fixed-iteration XOR accumulator).
- **Separation of Privilege**: A Management Token authorizes editing, changing expiration, rotating ownership, or deleting a note—it **never** grants the ability to decrypt Key Mode or Password Mode ciphertext.
- **Explicit Encryption Mode Conversion**: Changing encryption mode requires decrypting the existing payload locally and explicitly re-encrypting under the target mode with a fresh 96-bit nonce.

## 4. Nonce Uniqueness & Context Binding (AAD)

- Every note creation and every update generates a fresh 96-bit CSPRNG nonce (`crypto.getRandomValues(12)`).
- On `PUT /api/v1/notes/:slug`, the API compares the incoming nonce against the stored nonce and rejects reuse with `400 NONCE_REUSED`.
- Binary AAD binds `cryptoVersion`, `encryptionMode`, `noteId`, `slug`, and either `keyVersion` (Public) or `(kdfParams, salt)` (Password), preventing:
  - Transplanting ciphertext between different slugs or re-created notes at the same slug
  - Downgrading or tampering with encryption mode, crypto version, KDF parameters, salt, or server key version

## 5. Lost Keys, Lost Passwords, and Server Key Rotation

- **Lost Key / Lost Password**: Scripta cannot recover lost keys or passwords for Key Mode or Password Mode notes. If the user still holds their Management Token, they may delete the locked note or adjust its expiration.
- **Weak Passwords**: Password Mode protects against casual access and raises offline cracking costs via Argon2id, but short or dictionary passwords remain vulnerable to offline brute-force attacks if an attacker obtains the ciphertext.
- **Public Mode Server Key Rotation**:
  1. Generate a new 32-byte Base64URL key (`version N+1`).
  2. Update `PUBLIC_ENCRYPTION_KEYS` secret to include both old and new keys (`1:<k1>,2:<k2>`) and set `PUBLIC_ENCRYPTION_ACTIVE_KEY_VERSION=2`.
  3. Deploy Worker (new/updated Public notes immediately encrypt with v2; existing v1 notes remain readable).
  4. Run `NotesService.reencryptPublicNotesBatch(1)` until `rotatedCount === 0` (each row is decrypted under v1 and re-encrypted under v2 with a fresh 96-bit nonce and updated AAD).
  5. Remove v1 from `PUBLIC_ENCRYPTION_KEYS` and redeploy.

## 6. Known Limitations

- No automatic plaintext compression is applied prior to encryption (avoids compression-oracle side channels such as CRIME/BREACH).
- Browser-side cryptography cannot defend against a compromised server delivering malicious JavaScript, a malicious browser extension, or a compromised endpoint device.
- Scripta has not yet undergone an independent cryptographic audit.
