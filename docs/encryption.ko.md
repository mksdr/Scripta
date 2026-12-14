# 암호화 아키텍처

암호화는 선택적 부가 기능이 아니라 Scripta의 핵심 기반입니다. PostgreSQL에 저장되는 모든 노트 본문은 인증된 암호문(authenticated ciphertext)입니다.

정확한 바이트 단위 직렬화, 바이너리 AAD 레이아웃 및 독립 구현을 위한 재현 가능한 테스트 벡터는 [docs/encryption-format.ko.md](encryption-format.ko.md)를 참고하세요.

## 1. 암호화 모드

### 키 모드 (기본값 — 종단간 암호화)

- **키 생성**: 브라우저가 `crypto.getRandomValues(new Uint8Array(32))`를 통해 암호학적으로 안전한 256비트 무작위 키를 생성합니다.
- **암호화 알고리즘**: 새로 생성된 96비트 논스와 128비트 인증 태그를 사용하는 AES-256-GCM.
- **키 전달**: URL 프래그먼트 `https://host/<slug>#key=<BASE64URL_KEY>`를 통해 공유합니다. RFC 3986 URL 프래그먼트는 HTTP 요청에 절대 포함되지 않으므로 서버는 복호화 키를 받지 않습니다.
- **프래그먼트 정리**: 페이지 로드 시 Scripta는 `#key=...`를 React 메모리 상태로만 파싱하고(`localStorage`에는 절대 저장하지 않음), `history.replaceState`를 통해 주소창에서 프래그먼트를 제거합니다.

### 비밀번호 모드 (종단간 암호화)

- **키 파생**: 브라우저가 전용 Web Worker 내부에서 새로 생성된 128비트 무작위 솔트와 함께 **Argon2id**(`hash-wasm` WebAssembly)를 실행합니다.
- **암호화 알고리즘**: 파생된 256비트 키, 새로 생성된 96비트 논스, 그리고 정확한 KDF 파라미터와 솔트를 바인딩하는 바이너리 AAD를 사용하는 AES-256-GCM.
- **제로 트러스트 KDF 파라미터 검증**: Argon2id를 실행하기 전에 브라우저는 침해된 서버로 인한 메모리/CPU 서비스 거부(DoS) 공격을 방지하기 위해 서버가 제공한 `kdfParams`를 프로토콜 v1 범위 기준으로 엄격히 검증합니다.
- **메모리 위생**: 파생된 키 바이트 배열은 Web Crypto 임포트 후 `finally` 블록에서 0으로 채워집니다(`derivedKey.fill(0)`).

### 공개 모드 (서버 저장 시 암호화 — 종단간 암호화 아님)

- **범위**: URL을 아는 누구나 노트를 읽을 수 있습니다. Scripta는 UI에서 공개 모드를 **종단간 암호화 아님(Not End-to-End Encrypted)**으로 명시적으로 표시합니다.
- **목적**: 데이터베이스 덤프나 읽기 전용 PostgreSQL 침해로부터 저장된 데이터를 보호하는 심층 방어 계층입니다.
- **키 관리**: 버전 관리되는 256비트 AES 키는 Neon PostgreSQL이 아닌 Cloudflare Workers Secrets(`PUBLIC_ENCRYPTION_KEYS`)에만 저장됩니다. 각 행에는 `key_version`이 기록되며 이는 AAD에서도 인증됩니다.

## 2. Argon2id 파라미터 선정 (RFC 9106 및 OWASP 평가)

전용 서버용 RFC 9106 권장 사항(`2 GiB / t=1 / p=4`, 메모리 제약 환경용 `64 MiB / t=3 / p=4`)과 OWASP Password Storage Cheat Sheet 기준(`19 MiB / t=2 / p=1` 및 `46 MiB / t=1 / p=1`)을 함께 평가했습니다.

### 브라우저 WASM 제약 사항 및 측정 벤치마크

- 멀티스레드 WASM(`parallelism > 1`)은 엄격한 COOP/COEP 교차 출처 격리와 함께 `SharedArrayBuffer`를 요구하며 브라우저 호환성 문제를 유발하므로, 단일 스레드 Web Worker 실행을 위해 `parallelism = 1`을 선택했습니다.
- 모바일 브라우저(특히 iOS Safari)는 탭당 WASM 선형 메모리 상한을 더 엄격하게 적용하므로 구형 스마트폰에서는 `> 128 MiB`가 불안정할 수 있는 반면, `64 MiB`는 모바일 예산 내에서 안전하게 동작합니다.
- **`hash-wasm`의 측정된 Node/WASM 실행 시간 (`packages/crypto/test/crypto.test.ts`)**:
  - `64 MiB (65,536 KiB), t=3, p=1`: 파생당 **약 634 ms** (중급 모바일 WASM에서 약 1.2–2.2초 추정)
  - `19 MiB (19,456 KiB), t=2, p=1`: 파생당 **약 115 ms**

### 선정된 프로토콜 v1 기본값 및 허용 범위

- **기본값**: `algorithm = "argon2id"`, `memoryKiB = 65536` (64 MiB), `iterations = 3`, `parallelism = 1`, `hashLength = 32`, `salt = 16 bytes`.
- **엄격한 클라이언트 및 서버 허용 범위 (v1)**:
  - `memoryKiB`: `19456..65536` (19 MiB ~ 64 MiB)
  - `iterations`: `2..5`
  - `parallelism`: `1..4`
  - `memoryKiB * iterations <= 262144` (256 MiB-passes 상한)
  - `hashLength === 32`

## 3. 소유권 분리 (관리 토큰)

- 256비트 무작위 관리 토큰(`crypto.getRandomValues(32)`)은 복호화 키와 독립적으로 생성됩니다.
- 노트 생성/교체 시 `SHA-256(tokenRawBytes)`(32바이트)만 전송되어 `notes.management_token_hash`에 저장됩니다.
- 권한이 필요한 API 요청(`PUT`, `DELETE`, `PATCH /settings`, `POST /token/rotate`)은 `Authorization: Bearer <MANAGEMENT_TOKEN>`으로 인증하며, 상수 시간 비교(`crypto.subtle.timingSafeEqual` 또는 고정 반복 XOR 누산기)로 검증합니다.
- **권한 분리**: 관리 토큰은 노트 수정, 만료 기간 변경, 소유권 교체 또는 삭제 권한만 부여하며, 키 모드 또는 비밀번호 모드 암호문을 복호화할 권한은 **절대** 부여하지 않습니다.
- **명시적 암호화 모드 변환**: 암호화 모드를 변경하려면 기존 페이로드를 로컬에서 복호화한 뒤 새로운 96비트 논스로 대상 모드에 맞게 명시적으로 재암호화해야 합니다.

## 4. 논스 고유성 및 컨텍스트 바인딩 (AAD)

- 모든 노트 생성 및 수정 시 새로운 96비트 CSPRNG 논스(`crypto.getRandomValues(12)`)를 생성합니다.
- `PUT /api/v1/notes/:slug` 요청 시 API는 전달된 논스를 저장된 논스와 비교하여 재사용을 `400 NONCE_REUSED`로 거부합니다.
- 바이너리 AAD는 `cryptoVersion`, `encryptionMode`, `noteId`, `slug`, 그리고 `keyVersion`(공개 모드) 또는 `(kdfParams, salt)`(비밀번호 모드)를 바인딩하여 다음을 방지합니다:
  - 서로 다른 슬러그 간 또는 동일 슬러그에 재생성된 노트 간 암호문 이식
  - 암호화 모드, 암호화 버전, KDF 파라미터, 솔트 또는 서버 키 버전의 다운그레이드 및 변조

## 5. 분실된 키, 분실된 비밀번호 및 서버 키 교체

- **키 / 비밀번호 분실**: Scripta는 키 모드 또는 비밀번호 모드 노트의 분실된 키나 비밀번호를 복구할 수 없습니다. 사용자가 여전히 관리 토큰을 보유하고 있다면 잠긴 노트를 삭제하거나 만료 기간을 조정할 수 있습니다.
- **약한 비밀번호**: 비밀번호 모드는 우연한 접근을 방지하고 Argon2id를 통해 오프라인 크래킹 비용을 크게 높이지만, 공격자가 암호문을 획득한 경우 짧거나 사전에 있는 비밀번호는 오프라인 무차별 대입 공격에 취약합니다.
- **공개 모드 서버 키 교체**:
  1. 새로운 32바이트 Base64URL 키(`version N+1`)를 생성합니다.
  2. `PUBLIC_ENCRYPTION_KEYS` 시크릿에 기존 키와 새 키를 모두 포함하도록 업데이트하고(`1:<k1>,2:<k2>`), `PUBLIC_ENCRYPTION_ACTIVE_KEY_VERSION=2`로 설정합니다.
  3. Worker를 배포합니다(신규/수정 공개 노트는 즉시 v2로 암호화되며 기존 v1 노트는 계속 읽을 수 있습니다).
  4. `rotatedCount === 0`이 될 때까지 `NotesService.reencryptPublicNotesBatch(1)`을 실행합니다(각 행은 v1으로 복호화된 뒤 새로운 96비트 논스와 업데이트된 AAD로 v2로 재암호화됩니다).
  5. `PUBLIC_ENCRYPTION_KEYS`에서 v1을 제거하고 재배포합니다.

## 6. 알려진 한계점

- 암호화 전 자동 평문 압축은 적용하지 않습니다(CRIME/BREACH와 같은 압축 오라클 부채널 공격 방지).
- 브라우저 측 암호화는 악성 JavaScript를 전달하는 침해된 서버, 악성 브라우저 확장 프로그램 또는 침해된 엔드포인트 기기를 방어할 수 없습니다.
- Scripta는 아직 독립적인 암호화 감사를 받지 않았습니다.
