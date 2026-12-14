# 암호화 포맷 명세 (프로토콜 v1)

이 명세는 **Scripta Crypto Protocol v1** (`cryptoVersion = 1`)에서 사용하는 정확한 플랫폼 및 언어 독립적 바이너리 포맷을 정의합니다. 이 명세를 구현하는 모든 독립 클라이언트(Python, Go, Rust, CLI 등)는 비트 단위로 동일한 암호문을 생성하고 검증할 수 있습니다.

## 1. 프리미티브 및 인코딩

- **대칭 AEAD**: AES-256-GCM (NIST SP 800-38D)
  - 키 길이: `32`바이트 (256비트)
  - 논스(IV) 길이: `12`바이트 (96비트), 암호화마다 새로운 CSPRNG 값 사용
  - 인증 태그 길이: `16`바이트 (128비트), 암호문 뒤에 덧붙임 (`ciphertext || tag`)
- **비밀번호 KDF**: Argon2id (RFC 9106)
  - 출력 길이: `32`바이트
  - 솔트 길이: `16`바이트 (128비트)
  - 기본 v1 파라미터: `memoryKiB = 65536`, `iterations = 3`, `parallelism = 1`
- **관리 토큰 해시**: 원본 `32`바이트 토큰에 대한 SHA-256 (`32`바이트 출력)
- **Base64URL 인코딩**: **`=` 패딩을 엄격히 금지**하는 RFC 4648 Section 5 알파벳(`A-Z`, `a-z`, `0-9`, `-`, `_`). 디코더는 패딩, 공백, 유효하지 않은 길이(`len % 4 == 1`), 0이 아닌 후행 패딩 비트(RFC 4648 Section 3.5)를 반드시 거부해야 합니다.
- **정수 엔디안**: 바이너리 구조의 모든 멀티바이트 정수는 **부호 없는 빅 엔디안(네트워크 바이트 순서)**입니다.

## 2. 평문 페이로드 직렬화 (버전 1)

암호화 전에 논리적 노트 문서는 **UTF-8 JSON**으로 직렬화됩니다(압축 없음):

```json
{
  "version": 1,
  "title": "Example",
  "format": "code",
  "language": "python",
  "content": "print('Hello, World!')"
}
```

필드 규칙:

- `version`: 정수 리터럴 `1`
- `title`: UTF-8 문자열, 최대 `200`자 (`""` 가능)
- `format`: `"plain" | "markdown" | "code"`
- `language`: `format === "code"`일 때 필수 (지원하는 19개 언어 ID 중 하나); 그 외에는 생략 또는 `null`
- `content`: UTF-8 문자열, 최대 `262144` UTF-8 바이트 (256 KiB)
- 직렬화된 JSON의 전체 UTF-8 바이트 길이는 `266240`바이트(260 KiB)를 초과할 수 없습니다.

## 3. 추가 인증 데이터(AAD) 바이너리 레이아웃 (v1)

모호성이나 구분자 충돌을 방지하기 위해 모든 필드는 명시적인 빅 엔디안 길이 접두사와 함께 연결됩니다:

```text
+------------------+-----------+--------------------------------------------------+
| Field            | Size      | Value                                            |
+------------------+-----------+--------------------------------------------------+
| magic            | 11 bytes  | ASCII "scripta-aad" (736372697074612d616164)     |
| cryptoVersion    | 2 bytes   | uint16 BE (0x0001)                               |
| modeCode         | 1 byte    | uint8 (1=public, 2=password, 3=key)              |
| noteIdLen        | 2 bytes   | uint16 BE (UTF-8 noteId 길이; 0x0024 = 36)        |
| noteId           | variable  | UTF-8 정규 소문자 UUID 문자열                      |
| slugLen          | 2 bytes   | uint16 BE (UTF-8 정규화된 slug 길이)               |
| slug             | variable  | UTF-8 정규화된 소문자 ASCII slug                   |
| modeContext      | variable  | modeCode에 따라 다름 (아래 참조)                   |
+------------------+-----------+--------------------------------------------------+
```

### `modeCode`별 `modeContext`

1. **공개 모드 (`modeCode = 1`)**:
   - `keyVersion`: `uint16 BE` (2바이트, `1..32767`)
2. **비밀번호 모드 (`modeCode = 2`)**:
   - `kdfId`: `uint8` (`0x01` = Argon2id)
   - `memoryKiB`: `uint32 BE` (4바이트)
   - `iterations`: `uint32 BE` (4바이트)
   - `parallelism`: `uint8` (1바이트)
   - `saltLen`: `uint16 BE` (2바이트, `0x0010` = 16)
   - `salt`: 원본 솔트 바이트 (16바이트)
3. **키 모드 (`modeCode = 3`)**:
   - `reserved`: `uint8` (`0x00`, 1바이트)

## 4. URL 프래그먼트 포맷

클라이언트 전용 비밀 값은 `&`로 구분된 `key=value` 쌍으로 URL 프래그먼트에 인코딩됩니다:

- **키 모드 읽기 URL**: `https://<host>/<slug>#key=<BASE64URL_32B_KEY>`
- **키 모드 관리 URL**: `https://<host>/<slug>#key=<BASE64URL_32B_KEY>&manage=<BASE64URL_32B_TOKEN>`
- **비밀번호 / 공개 모드 관리 URL**: `https://<host>/<slug>#manage=<BASE64URL_32B_TOKEN>`

## 5. 프로토콜 버전 관리 규칙

- `cryptoVersion`은 모든 `notes` 레코드에 명시적으로 저장되며 API 응답으로 반환됩니다.
- 클라이언트는 복호화를 시도하기 전에 반드시 `cryptoVersion`을 확인해야 하며, 인식할 수 없는 버전인 경우 깔끔하게 실패(`UNSUPPORTED_VERSION`)해야 합니다.
- 향후 프로토콜 개정(`cryptoVersion = 2` 등)에서는 만료되지 않은 기존 노트를 계속 읽을 수 있도록 반드시 v1 복호화 지원을 유지해야 합니다.

## 6. 재현 가능한 테스트 벡터 (CI 검증)

이 벡터들은 [packages/crypto/test/crypto.test.ts](../packages/crypto/test/crypto.test.ts)에서 매 테스트 실행 시 검증됩니다.

### 공통 입력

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
- `nonce` (12바이트 hex): `a0a1a2a3a4a5a6a7a8a9aaab`
  - Base64URL: `oKGio6Slpqeoqaqr`

### 벡터 1 — 키 모드 (`modeCode = 3`)

- `key` (32바이트 hex): `000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f`
  - Base64URL: `AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8`
- `AAD` (hex):
  ```text
  736372697074612d616164000103002430303030303030302d303030302d343030302d383030302d303030303030303030303031000b766563746f722d6e6f746500
  ```
- `ciphertext || tag` (Base64URL):
  ```text
  nToKSDe4a9AMR73iK1i0twTAPDKolQcU_WNW6hqJWSO0GTWSzlZxB33_a6xsWK_bK3ooLxexfRtjZCku3QTt39qeqU1TyoqUkYyLOrXsvMikZd-M4on8FoIaErrm9T_466UMgiHT5Mh1IIVKDt-O5P1Dz5l_8Q
  ```

### 벡터 2 — 공개 모드 (`modeCode = 1`, `keyVersion = 1`)

- `key` (32바이트 hex): `000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f`
- `AAD` (hex):
  ```text
  736372697074612d616164000101002430303030303030302d303030302d343030302d383030302d303030303030303030303031000b766563746f722d6e6f74650001
  ```
- `ciphertext || tag` (Base64URL):
  ```text
  nToKSDe4a9AMR73iK1i0twTAPDKolQcU_WNW6hqJWSO0GTWSzlZxB33_a6xsWK_bK3ooLxexfRtjZCku3QTt39qeqU1TyoqUkYyLOrXsvMikZd-M4on8FoIaErrm9T_466UMgiHTyzWxQ-JYUJ0MlV6mOdb0fQ
  ```

### 벡터 3 — 비밀번호 모드 (`modeCode = 2`)

- `password`: `scripta-test-vector-password`
- `salt` (16바이트 hex): `101112131415161718191a1b1c1d1e1f`
  - Base64URL: `EBESExQVFhcYGRobHB0eHw`
- `kdfParams`: `{"algorithm":"argon2id","memoryKiB":19456,"iterations":2,"parallelism":1,"hashLength":32}`
- `derivedKey` (32바이트 hex):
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
