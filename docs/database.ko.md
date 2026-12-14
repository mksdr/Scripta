# 데이터베이스 설계 및 수명 주기

Scripta는 [apps/api/migrations/](../apps/api/migrations/)에 추적되는 SQL 마이그레이션과 함께 **Drizzle ORM**으로 관리되는 **Neon PostgreSQL**을 사용합니다.

## 테이블

### `notes`

암호화된 노트 암호문과 최소한의 운영 메타데이터를 저장합니다. 평문 제목과 본문은 별도 컬럼에 **절대** 저장되지 않습니다.

| 컬럼                    | 타입          | Nullable | 제약 조건 / 설명                                                                         |
| :---------------------- | :------------ | :------- | :--------------------------------------------------------------------------------------- |
| `id`                    | `UUID`        | 아니오   | `PRIMARY KEY` (AAD에 바인딩됨)                                                           |
| `slug`                  | `VARCHAR(64)` | 아니오   | `UNIQUE`, `CHECK (slug ~ '^[a-z0-9_-]{3,64}$')`                                          |
| `ciphertext`            | `BYTEA`       | 아니오   | AES-256-GCM `ciphertext \|\| tag`, `CHECK (octet_length BETWEEN 16 AND 266256)`          |
| `nonce`                 | `BYTEA`       | 아니오   | 96비트 CSPRNG 논스, `CHECK (octet_length = 12)`                                          |
| `salt`                  | `BYTEA`       | 예       | 128비트 Argon2id 솔트 (비밀번호 모드 전용), `CHECK (salt IS NULL OR octet_length >= 16)` |
| `encryption_mode`       | `SMALLINT`    | 아니오   | `1` = 공개, `2` = 비밀번호, `3` = 키                                                     |
| `crypto_version`        | `SMALLINT`    | 아니오   | 프로토콜 버전 (`>= 1`)                                                                   |
| `key_version`           | `SMALLINT`    | 예       | 서버 키 버전 (공개 모드 전용, `>= 1`)                                                    |
| `kdf_params`            | `JSONB`       | 예       | Argon2id 파라미터 (비밀번호 모드 전용)                                                   |
| `management_token_hash` | `BYTEA`       | 아니오   | 256비트 관리 토큰의 SHA-256 해시, `CHECK (octet_length = 32)`                            |
| `revision`              | `BIGINT`      | 아니오   | `1`부터 시작, 낙관적 동시성 제어를 위해 단조 증가                                        |
| `created_at`            | `TIMESTAMPTZ` | 아니오   | 기본값 `NOW()`                                                                           |
| `updated_at`            | `TIMESTAMPTZ` | 아니오   | 기본값 `NOW()`                                                                           |
| `expires_at`            | `TIMESTAMPTZ` | 아니오   | `CHECK (expires_at > created_at)`                                                        |

#### 모드별 데이터베이스 불변식 (`chk_notes_mode_fields`)

PostgreSQL `CHECK` 제약 조건과 Zod 검증 모두에서 직접 강제됩니다:

- `encryption_mode = 1` (공개): `key_version IS NOT NULL`, `salt IS NULL`, `kdf_params IS NULL`
- `encryption_mode = 2` (비밀번호): `key_version IS NULL`, `salt IS NOT NULL`, `kdf_params IS NOT NULL`
- `encryption_mode = 3` (키): `key_version IS NULL`, `salt IS NULL`, `kdf_params IS NULL`

#### 인덱스

- `notes_slug_unique`: O(log n) 조회 및 원자적 충돌 방지를 위한 `(slug)` 유니크 B-tree 인덱스
- `idx_notes_expires_at`: 빠른 Cron 배치 만료 정리를 위한 `(expires_at)` B-tree 인덱스
- `idx_notes_public_key_version`: 서버 키 교체 배치를 위한 `(encryption_mode, key_version)` 복합 인덱스

### `slug_tombstones`

만료되거나 삭제된 공유 링크가 동일한 슬러그에 새로 생성된 공격자의 노트를 조용히 가리키게 되는 **링크 하이재킹(link-hijacking)**을 완화합니다.

| 컬럼                 | 타입          | Nullable | 설명                                                                                                                  |
| :------------------- | :------------ | :------- | :-------------------------------------------------------------------------------------------------------------------- |
| `slug`               | `VARCHAR(64)` | 아니오   | `PRIMARY KEY`                                                                                                         |
| `reason`             | `VARCHAR(16)` | 아니오   | `'deleted' \| 'expired' \| 'removed'`                                                                                 |
| `deleted_token_hash` | `BYTEA`       | 예       | 권한 있는 `DELETE` 재시도(`204`)의 멱등성을 지원하기 위해 `reason = 'deleted'`일 때만 채워지며, 툼스톤 만료 시 삭제됨 |
| `created_at`         | `TIMESTAMPTZ` | 아니오   | 기본값 `NOW()`                                                                                                        |
| `reusable_after`     | `TIMESTAMPTZ` | 아니오   | 삭제/만료 후 기본 `30`일 (운영자 악용 제재 삭제 시 `365`일)                                                           |

### `abuse_reports`

신고자의 IP 주소를 추적하지 않는 운영자 중재용 최소 큐입니다.

| 컬럼         | 타입          | Nullable | 설명                                                            |
| :----------- | :------------ | :------- | :-------------------------------------------------------------- |
| `id`         | `UUID`        | 아니오   | `PRIMARY KEY`                                                   |
| `slug`       | `VARCHAR(64)` | 아니오   | 신고된 슬러그 (인덱스됨)                                        |
| `reason`     | `VARCHAR(32)` | 아니오   | `malware \| phishing \| illegal \| harassment \| spam \| other` |
| `details`    | `TEXT`        | 예       | 선택적 일반 텍스트 설명 (최대 2,000자)                          |
| `status`     | `VARCHAR(16)` | 아니오   | `'open' \| 'reviewed' \| 'actioned' \| 'dismissed'`             |
| `created_at` | `TIMESTAMPTZ` | 아니오   | 기본값 `NOW()`                                                  |

## 마이그레이션 워크플로

스키마 소스: [apps/api/src/db/schema.ts](../apps/api/src/db/schema.ts)  
생성된 SQL 마이그레이션: [apps/api/migrations/](../apps/api/migrations/)

```bash
# schema.ts 변경 후 새 SQL 마이그레이션 생성
pnpm db:generate

# DATABASE_URL(스테이징 / 프로덕션)에 마이그레이션 적용
DATABASE_URL="postgresql://..." pnpm db:migrate
```

CI와 프로덕션이 동일한 결정론적 스키마를 공유하도록 생성된 SQL 마이그레이션 파일과 `apps/api/migrations/meta/`를 항상 Git에 커밋하세요.

## 만료, 삭제 및 백업에 대한 투명한 안내

- **즉시 만료 적용**: 모든 조회 및 변경 쿼리는 `expires_at > NOW()`를 요구하므로, Cron이 실행되기 전이라도 만료된 노트는 만료 시점에 즉시 접근할 수 없게 됩니다.
- **배치 영구 삭제**: Cloudflare Cron Trigger(`*/15 * * * *`)가 `NotesService.purgeExpiredNotes(500)`을 호출하여 만료된 행을 원자적으로 삭제하고, `'expired'` 툼스톤을 기록하며, `reusable_after`가 지난 툼스톤을 삭제합니다.
- **백업 및 PITR 보존**: Neon PostgreSQL에서 행을 삭제하면 실시간 쿼리에서는 즉시 제거되지만, Neon의 시점 복구(PITR) 이력에는 구성된 보존 기간(예: Neon 무료 티어의 경우 24시간)이 지날 때까지 과거 스토리지 블록이 남아 있습니다. 클라이언트 암호화 노트는 모든 백업에서 인증된 암호문 상태로 유지됩니다.
