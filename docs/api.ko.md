# REST API 레퍼런스 (`/api/v1`)

모든 엔드포인트는 `/api/v1` 아래에서 프론트엔드와 동일한 출처(same origin)로 제공됩니다. 모든 `/api/*` 응답에는 `Cache-Control: no-store, max-age=0`, `Pragma: no-cache`, `X-Robots-Tag: noindex, nofollow` 및 전체 보안 헤더가 포함됩니다.

기계가 읽을 수 있는 [OpenAPI 문서](https://scripta.mksdr.bid/openapi.json)가 v1 노트 작업을 설명합니다. 노트 라우트나 공유 스키마를 변경할 때 함께 업데이트하세요.

모든 요청 및 응답 페이로드는 [packages/protocol/src/api.ts](../packages/protocol/src/api.ts)에 정의된 Zod 스키마로 검증됩니다.

## 공통 규칙

- **Content-Type**: 모든 `POST`, `PUT`, `PATCH` 요청에는 `application/json`이 필수입니다.
- **요청 본문 크기 제한**: JSON 파싱 전에 최대 `409,600`바이트(400 KiB) 제한을 적용합니다(`413 PAYLOAD_TOO_LARGE`).
- **바이너리 인코딩**: 모든 바이너리 필드(`ciphertext`, `nonce`, `salt`, `managementTokenHash`)는 **패딩 없는 RFC 4648 Section 5 Base64URL** 문자열로 전송되며 PostgreSQL `BYTEA`로 저장됩니다.
- **관리 토큰 인증**: `PUT`, `DELETE`, `PATCH /settings`, `POST /token/rotate` 요청에서만 다음 헤더로 전송됩니다:
  ```http
  Authorization: Bearer <43-char-Base64URL-256-bit-token>
  ```
- **에러 응답 형식**:
  ```json
  {
    "error": {
      "code": "REVISION_CONFLICT",
      "message": "The note was updated by another request. Reload and retry."
    }
  }
  ```

## 엔드포인트

### `GET /api/v1/health`

데이터베이스 연결 상태 및 유지보수 상태를 반환합니다.

- **200 OK** (DB에 연결할 수 없는 경우 **503 Service Unavailable**):
  ```json
  {
    "status": "ok",
    "database": "ok",
    "readOnly": false,
    "timestamp": "2026-12-13T12:00:00.000Z"
  }
  ```

### `GET /api/v1/notes/:slug`

만료되지 않은 노트를 조회합니다. 노트를 생성하거나 슬러그를 예약하지 않습니다.

- **200 OK (공개 모드)**:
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
- **200 OK (키 모드)**: `ciphertext`와 `nonce`(Base64URL)를 반환하며 평문은 포함하지 않습니다.
- **200 OK (비밀번호 모드)**: `ciphertext`, `nonce`, `salt`, `kdfParams`를 반환하며 평문은 포함하지 않습니다.
- **400 Bad Request**: `INVALID_SLUG` 또는 `RESERVED_SLUG`.
- **404 Not Found**: `NOTE_NOT_FOUND` (존재하지 않거나 만료됨).

### `POST /api/v1/notes`

새 노트를 원자적으로 생성합니다. 속도 제한이 적용됩니다(기본값: IP당 시간당 10개 노트).

- **요청 (키 모드)**:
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
- **요청 (비밀번호 모드)**: 키 모드와 동일하며 `salt`(16바이트 Base64URL)와 `kdfParams`가 추가됩니다.
- **요청 (공개 모드)**: `id`와 `slug`는 선택 사항이며, `ciphertext`/`nonce` 대신 `payload`를 포함합니다.
- **응답**:
  - **201 Created**: `{ id, slug, encryptionMode, cryptoVersion, revision: 1, createdAt, updatedAt, expiresAt }`
  - **400 Bad Request**: 검증 오류 (`INVALID_REQUEST`, `INVALID_SLUG`, `RESERVED_SLUG`)
  - **409 Conflict**: `SLUG_TAKEN` (활성 노트 존재) 또는 `SLUG_UNAVAILABLE` (툼스톤 쿨다운 활성)
  - **413 Payload Too Large**: `PAYLOAD_TOO_LARGE`
  - **429 Too Many Requests**: `RATE_LIMITED` (`Retry-After` 헤더 포함)
  - **503 Service Unavailable**: `SERVICE_UNAVAILABLE` (긴급 읽기 전용) 또는 `STORAGE_LIMIT_REACHED`

### `PUT /api/v1/notes/:slug`

낙관적 동시성 제어(optimistic concurrency control)를 사용하여 노트 내용을 수정하거나 암호화 모드를 원자적으로 변환합니다.

- **헤더**: `Authorization: Bearer <MANAGEMENT_TOKEN>`
- **본문**: `encryptionMode`로 구분되며 항상 `expectedRevision`(1 이상의 정수)과 선택적 `expiresIn`을 포함합니다. 클라이언트 암호화 업데이트는 반드시 저장된 논스와 다른 새로운 `nonce`를 제공해야 합니다(그렇지 않으면 `400 NONCE_REUSED`).
- **응답**: `200 OK` (`revision: expectedRevision + 1` 포함), `400`, `401 UNAUTHORIZED`, `403 FORBIDDEN`, `404 NOTE_NOT_FOUND`, `409 REVISION_CONFLICT`, `503`.

### `DELETE /api/v1/notes/:slug`

노트를 즉시 삭제하고 재사용 쿨다운 툼스톤을 원자적으로 기록합니다. 툼스톤 기간 동안 유효한 토큰으로 재시도하는 권한 있는 소유자에게는 **멱등성(Idempotent)**을 보장합니다.

- **헤더**: `Authorization: Bearer <MANAGEMENT_TOKEN>`
- **응답**: `204 No Content`, `401`, `403`, `404`, `409 REVISION_CONFLICT`.
- 인증 후 삭제 전에 다른 요청이 관리 토큰을 교체한 경우 서버는 `409`를 반환합니다. 노트를 다시 불러온 뒤 현재 토큰으로 재시도하세요.

### `PATCH /api/v1/notes/:slug/settings`

만료 기간을 업데이트하고(최대 365일 보존 제한) `revision`을 증가시킵니다.

- **헤더**: `Authorization: Bearer <MANAGEMENT_TOKEN>`
- **본문**: `{ "expectedRevision": 1, "expiresIn": "7d" }`
- **응답**: `200 OK`, `400`, `401`, `403`, `404`, `409 REVISION_CONFLICT`.

### `POST /api/v1/notes/:slug/token/rotate`

`management_token_hash`를 원자적으로 교체하여 이전 관리 토큰을 즉시 무효화합니다.

- **헤더**: `Authorization: Bearer <CURRENT_MANAGEMENT_TOKEN>`
- **본문**: `{ "expectedRevision": 1, "newManagementTokenHash": "<Base64URL SHA-256>" }`
- **응답**: `200 OK`, `400`, `401`, `403`, `404`, `409 REVISION_CONFLICT`.

### `POST /api/v1/reports`

대상 슬러그의 존재 여부를 노출하지 않고 악용 신고를 제출합니다. 속도 제한이 적용됩니다(IP당 시간당 5회).

- **본문**: `{ "slug": "target-slug", "reason": "phishing", "details": "optional context" }`
- **응답**: `202 Accepted` `{ id, status: "received", createdAt }`, `400`, `429`.
