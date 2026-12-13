# Security Policy

Security is Scripta's highest priority. This document outlines our security design, honest limitations, HTTP security posture, and how to report vulnerabilities.

## Supported Versions

| Version          | Supported |
| :--------------- | :-------- |
| `0.1.x` (`main`) | Yes       |

## Reporting a Vulnerability

Please **do not** open public GitHub issues for suspected security vulnerabilities.

Instead, report vulnerabilities privately via GitHub Security Advisories (`Security -> Advisories -> Report a vulnerability`) or by contacting the repository maintainers directly. Include:

- A clear description of the vulnerability and impact
- Reproduction steps or proof-of-concept
- Affected component (`packages/crypto`, `packages/protocol`, `apps/api`, `apps/web`)

We aim to acknowledge reports within 72 hours and coordinate disclosure once a fix is verified.

## Security Architecture Summary

1. **Authenticated Encryption (AES-256-GCM)**
   - 256-bit keys, fresh 96-bit CSPRNG nonces (`crypto.getRandomValues`) on every creation and update, and 128-bit authentication tags.
   - Server explicitly rejects reusing the previous nonce on encrypted updates (`400 NONCE_REUSED`).
   - Canonical binary Additional Authenticated Data (AAD) binds `cryptoVersion`, `encryptionMode`, `noteId`, `slug`, and mode-specific parameters (`keyVersion` for Public Mode; `kdfParams` + `salt` for Password Mode) to prevent ciphertext transplanting and parameter tampering.
2. **Password Key Derivation (Argon2id)**
   - Client-side Argon2id via WebAssembly (`hash-wasm`) executed in a dedicated Web Worker.
   - Default v1 parameters: `64 MiB` memory (`65536 KiB`), `3` iterations, `parallelism = 1`, `128-bit` random salt.
   - Strict parameter ceiling enforced before executing KDF (`memoryKiB <= 65536`, `iterations <= 5`, `memoryKiB * iterations <= 262144`) to defend against malicious server parameter DoS.
3. **Separated Ownership (Management Token)**
   - 256-bit random tokens generated locally in the browser; only the SHA-256 hash is sent on creation/rotation and stored in PostgreSQL.
   - Verified in constant time; transmitted only via `Authorization: Bearer` on privileged mutation/delete requests.
   - Holding a management token **never** grants decryption access to Key Mode or Password Mode notes.
4. **URL Fragment Hygiene**
   - Sensitive fragments (`#key=...`, `#manage=...`) are parsed into React memory state only (never written to `localStorage`) and immediately removed from the address bar with `history.replaceState`.
   - Read Links and PRIVATE Management Links are visually separated and Management Links are masked by default.
5. **Markdown & XSS Hardening**
   - Raw HTML is disabled (`rehype-raw` is intentionally not installed).
   - `rehype-sanitize` enforces a strict AST allowlist; `urlTransform` allows only `https:`, `http:`, `mailto:`, and `#` anchors.
   - External images are blocked in both the Markdown renderer and via CSP `img-src 'self'` to prevent tracking pixels and IP leakage.

## Content Security Policy (CSP) & Exceptions

Scripta enforces a strict CSP across both Worker responses and Static Assets (`apps/web/public/_headers`):

```text
default-src 'none';
script-src 'self' 'wasm-unsafe-eval';
style-src 'self' 'unsafe-inline';
img-src 'self';
font-src 'self';
connect-src 'self';
worker-src 'self';
object-src 'none';
frame-src 'none';
frame-ancestors 'none';
base-uri 'self';
form-action 'self';
upgrade-insecure-requests
```

Documented minimal exceptions:

- **`script-src 'wasm-unsafe-eval'`**: Required by modern browsers to compile/instantiate the `hash-wasm` Argon2id WebAssembly module. Unlike `'unsafe-eval'`, it does **not** permit `eval()`, `new Function()`, or string-to-JS execution.
- **`style-src 'unsafe-inline'`**: Required because CodeMirror 6 (`style-mod`) dynamically injects scoped `<style>` elements for editor layout and syntax tokens. All script execution remains strictly restricted to `'self'`.

## Honest Limitations (What Scripta Does NOT Claim)

- **Compromised Server / Malicious Frontend Updates**: Browser-based client-side encryption cannot protect against a malicious or compromised server serving tampered JavaScript that exfiltrates keys or passwords.
- **Compromised Client Environment**: Browser extensions, malware on the user's device, or shoulder-surfing can read plaintext or secrets in memory.
- **No Independent Audit Yet**: Scripta has not undergone an independent third-party security or cryptographic audit. We do not claim certified security or absolute "zero-knowledge" guarantees.
- **Public Mode Is NOT E2EE**: Public notes are readable by anyone with the URL; server-side AES-256-GCM encryption protects against database compromise only.
- **Weak Passwords**: Password Mode notes remain vulnerable to offline brute-force attacks if an attacker obtains the stored ciphertext and the user selected a weak password.

See [docs/threat-model.md](docs/threat-model.md) and [docs/encryption.md](docs/encryption.md) for the complete analysis.
