# Encryption Format Specification (Protocol v1)

This specification defines the exact, platform- and language-independent binary formats used by **Scripta Crypto Protocol v1** (`cryptoVersion = 1`). Any independent client (Python, Go, Rust, CLI, etc.) implementing this specification will produce and verify bit-for-bit identical ciphertexts.

## 1. Primitives & Encodings

- **Symmetric AEAD**: AES-256-GCM (NIST SP 800-38D)
  - Key length: `32` bytes (256 bits)
  - Nonce (IV) length: `12` bytes (96 bits), CSPRNG fresh per encryption
  - Authentication tag length: `16` bytes (128 bits), appended to ciphertext (`ciphertext || tag`)
- **Password KDF**: Argon2id (RFC 9106)
  - Output length: `32` bytes
  - Salt length: `16` bytes (128 bits)
  - Default v1 parameters: `memoryKiB = 65536`, `iterations = 3`, `parallelism = 1`
- **Management Token Hash**: SHA-256 over the raw `32`-byte token (yielding `32` bytes)
- **Base64URL Encoding**: RFC 4648 Section 5 alphabet (`A-Z`, `a-z`, `0-9`, `-`, `_`) with **strictly NO `=` padding**. Decoders MUST reject padding, whitespace, invalid lengths (`len % 4 == 1`), and non-zero trailing padding bits (RFC 4648 Section 3.5).
- **Integer Endianness**: All multi-byte integers in binary structures are **unsigned big-endian (network byte order)**.

## 2. Plaintext Payload Serialization (Version 1)

Before encryption, the logical note document is serialized to **UTF-8 JSON** (no compression):

```json
{
  "version": 1,
  "title": "Example",
  "format": "code",
  "language": "python",
  "content": "print('Hello, World!')"
}
```

Field rules:

- `version`: integer literal `1`
- `title`: UTF-8 string, max `200` characters (may be `""`)
- `format`: `"plain" | "markdown" | "code"`
- `language`: required when `format === "code"` (one of the 19 supported language IDs); omitted or `null` otherwise
- `content`: UTF-8 string, max `262144` UTF-8 bytes (256 KiB)
- Total UTF-8 byte length of the serialized JSON MUST NOT exceed `266240` bytes (260 KiB).

## 3. Additional Authenticated Data (AAD) Binary Layout (v1)

All fields are concatenated with explicit big-endian length prefixes to prevent ambiguity or delimiter collisions:

```text
+------------------+-----------+--------------------------------------------------+
| Field            | Size      | Value                                            |
+------------------+-----------+--------------------------------------------------+
| magic            | 11 bytes  | ASCII "scripta-aad" (736372697074612d616164)     |
| cryptoVersion    | 2 bytes   | uint16 BE (0x0001)                               |
| modeCode         | 1 byte    | uint8 (1=public, 2=password, 3=key)              |
| noteIdLen        | 2 bytes   | uint16 BE (length of UTF-8 noteId; 0x0024 = 36)  |
| noteId           | variable  | UTF-8 canonical lowercase UUID string            |
| slugLen          | 2 bytes   | uint16 BE (length of UTF-8 normalized slug)      |
| slug             | variable  | UTF-8 normalized lowercase ASCII slug            |
| modeContext      | variable  | Depends on modeCode (see below)                  |
+------------------+-----------+--------------------------------------------------+
```

### `modeContext` by `modeCode`

1. **Public Mode (`modeCode = 1`)**:
   - `keyVersion`: `uint16 BE` (2 bytes, `1..32767`)
2. **Password Mode (`modeCode = 2`)**:
   - `kdfId`: `uint8` (`0x01` = Argon2id)
   - `memoryKiB`: `uint32 BE` (4 bytes)
   - `iterations`: `uint32 BE` (4 bytes)
   - `parallelism`: `uint8` (1 byte)
   - `saltLen`: `uint16 BE` (2 bytes, `0x0010` = 16)
   - `salt`: raw salt bytes (16 bytes)
3. **Key Mode (`modeCode = 3`)**:
   - `reserved`: `uint8` (`0x00`, 1 byte)

## 4. URL Fragment Format

Client-only secrets are encoded in the URL fragment using `&`-separated `key=value` pairs:

- **Key Mode Read URL**: `https://<host>/<slug>#key=<BASE64URL_32B_KEY>`
- **Key Mode Management URL**: `https://<host>/<slug>#key=<BASE64URL_32B_KEY>&manage=<BASE64URL_32B_TOKEN>`
- **Password / Public Management URL**: `https://<host>/<slug>#manage=<BASE64URL_32B_TOKEN>`

## 5. Protocol Versioning Rules

- `cryptoVersion` is stored explicitly on every `notes` record and returned in API responses.
- Clients MUST check `cryptoVersion` before attempting decryption and fail cleanly (`UNSUPPORTED_VERSION`) on unrecognized versions.
- Future protocol revisions (`cryptoVersion = 2`, etc.) MUST preserve v1 decryption support so existing unexpired notes remain readable.

## 6. Reproducible Test Vectors (Verified by CI)

These vectors are verified on every test run in [packages/crypto/test/crypto.test.ts](../packages/crypto/test/crypto.test.ts).

### Common Inputs

- `cryptoVersion`: `1`
- `noteId`: `00000000-0000-4000-8000-000000000001`
- `slug`: `vector-note`
- `plaintext` (UTF-8 JSON):
  ```json
  {
    "version": 1,
    "title": "Example",
    "format": "code",
    "language": "python",
    "content": "print('Hello, World!')"
  }
  ```
- `nonce` (12 bytes hex): `a0a1a2a3a4a5a6a7a8a9aaab`
  - Base64URL: `oKGio6Slpqeoqaqr`

### Vector 1 — Key Mode (`modeCode = 3`)

- `key` (32 bytes hex): `000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f`
  - Base64URL: `AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8`
- `AAD` (hex):
  ```text
  736372697074612d616164000103002430303030303030302d303030302d343030302d383030302d303030303030303030303031000b766563746f722d6e6f746500
  ```
- `ciphertext || tag` (Base64URL):
  ```text
  nToKSDe4a9AMR73iK1i0twTAPDKolQcU_WNW6hqJWSO0GTWSzlZxB33_a6xsWK_bK3ooLxexfRtjZCku3QTt39qeqU1TyoqUkYyLOrXsvMikZd-M4on8FoIaErrm9T_466UMgiHT5Mh1IIVKDt-O5P1Dz5l_8Q
  ```

### Vector 2 — Public Mode (`modeCode = 1`, `keyVersion = 1`)

- `key` (32 bytes hex): `000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f`
- `AAD` (hex):
  ```text
  736372697074612d616164000101002430303030303030302d303030302d343030302d383030302d303030303030303030303031000b766563746f722d6e6f74650001
  ```
- `ciphertext || tag` (Base64URL):
  ```text
  nToKSDe4a9AMR73iK1i0twTAPDKolQcU_WNW6hqJWSO0GTWSzlZxB33_a6xsWK_bK3ooLxexfRtjZCku3QTt39qeqU1TyoqUkYyLOrXsvMikZd-M4on8FoIaErrm9T_466UMgiHTyzWxQ-JYUJ0MlV6mOdb0fQ
  ```

### Vector 3 — Password Mode (`modeCode = 2`)

- `password`: `scripta-test-vector-password`
- `salt` (16 bytes hex): `101112131415161718191a1b1c1d1e1f`
  - Base64URL: `EBESExQVFhcYGRobHB0eHw`
- `kdfParams`: `{"algorithm":"argon2id","memoryKiB":19456,"iterations":2,"parallelism":1,"hashLength":32}`
- `derivedKey` (32 bytes hex):
  ```text
  1bbe8b0039ed4e364a508fcf9ccb0994e97d5b8629f9cd529e8c6275e525792c
  ```
- `AAD` (hex):
  ```text
  736372697074612d616164000102002430303030303030302d303030302d343030302d383030302d303030303030303030303031000b766563746f722d6e6f74650100004c0000000002010010101112131415161718191a1b1c1d1e1f
  ```
- `ciphertext || tag` (Base64URL):
  ```text
  cY_aU9omKfoqwfsrXFbeDiyUCljd-KBHpOF3rgIeAxi4fBAIZSNmlIkUq2xAuauMkzPnjlZZ13UWWlRQ0v9QaHZFkbvaJ_lG2p4BSHLHSiw4e-fsGZWnsCZNT-dytAh7meZgFr-uMZVejWNZzZFaoMlJiaKQHQ
  ```
