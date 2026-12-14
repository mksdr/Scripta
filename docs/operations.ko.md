# 운영 및 장애 대응 런북

## 1. 상태 모니터링

`GET /api/v1/health`를 주기적으로 확인합니다:

- `{"status":"ok","database":"ok","readOnly":false}`와 함께 `200 OK`가 반환되면 정상 운영 상태입니다.
- `{"status":"degraded","database":"error"}`와 함께 `503 Service Unavailable`이 반환되면 Neon 연결 장애를 의미합니다.

## 2. 프라이버시 보호 로깅

운영 로깅(`apps/api/src/middleware/safe-logger.ts`)은 다음 항목으로 엄격히 제한됩니다:

- `timestamp`, `method`, 파라미터화된 `route` (예: `/api/v1/notes/:slug`), `status`, `durationMs`.
- 실제 슬러그, 요청/응답 본문, 평문, 암호문, 비밀번호, 복호화 키, 관리 토큰, `Authorization` 헤더 및 원본 클라이언트 IP는 **절대 로그에 기록되지 않습니다**.

## 3. 긴급 읽기 전용 킬 스위치 및 스토리지 고갈 대응

자동화된 악용이나 예상치 못한 트래픽으로 인해 Neon 스토리지 한도가 위협받는 경우:

1. 긴급 읽기 전용 모드를 즉시 활성화합니다:
   - `wrangler.jsonc`(또는 Cloudflare 대시보드 -> Worker Settings -> Variables)에서 `EMERGENCY_READ_ONLY="true"`를 설정하고 배포합니다.
   - 효과: `POST /api/v1/notes`, `PUT /api/v1/notes/:slug`, `PATCH /settings`, `POST /token/rotate`는 즉시 `503 SERVICE_UNAVAILABLE`을 반환하며, `GET`(읽기)과 `DELETE`(사용자 자가 삭제)는 계속 정상 동작합니다.
2. 자동 스토리지 안전 가드:
   - 노트를 삽입하기 전에 `NotesService`는 활성 노트 수 `< MAX_TOTAL_ACTIVE_NOTES`(기본값 `100,000`) 및 활성 암호문 바이트 `< MAX_TOTAL_STORAGE_BYTES`(기본값 `400 MiB`)를 검증합니다. 둘 중 하나라도 초과하면 `503 STORAGE_LIMIT_REACHED`를 반환합니다.

## 4. 분산 엣지 환경에서의 속도 제한 동작

- `apps/api/wrangler.jsonc`는 60초 엣지 주기의 Cloudflare Workers 네이티브 Rate Limiting 바인딩(`NOTE_CREATE_LIMITER`, `API_READ_LIMITER`, `REPORT_LIMITER`)을 구성하며, 아이솔레이트 슬라이딩 윈도우 시간당 상한(기본값 `IP당 시간당 10개 노트`)과 함께 계층적으로 적용합니다.
- **분산 환경 주의사항**: Cloudflare Workers 속도 제한 카운터는 엣지 위치(PoP)별로 동작하며 아이솔레이트 메모리는 일시적이므로, 전 세계 모든 PoP에 걸쳐 엄격하게 직렬화된 전역 할당량을 강제하지는 않습니다. 대규모 분산 악용이 발생하는 경우 서드파티 추적 스크립트를 도입하지 않고 존(zone) 수준에서 Cloudflare WAF Rate Limiting Rules를 추가로 적용하세요.

## 5. 공개 모드 서버 암호화 키 교체 절차

**공개 모드 노트에만** 적용됩니다(키 모드 및 비밀번호 모드 노트는 클라이언트 측에서 암호화되므로 서버 키의 영향을 받지 않습니다).

1. **새 키 생성 (`version N+1`)**:
   ```bash
   node -e "console.log(Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url'))"
   ```
2. **이중 키 구성 배포**:
   - Workers Secret `PUBLIC_ENCRYPTION_KEYS`를 `"1:<OLD_KEY>,2:<NEW_KEY>"`로 업데이트합니다.
   - `PUBLIC_ENCRYPTION_ACTIVE_KEY_VERSION`을 `"2"`로 업데이트하고 배포합니다.
   - 이제 신규 및 수정되는 공개 노트는 버전 `2`로 암호화되며, 기존 버전 `1` 노트는 계속 읽을 수 있습니다.
3. **남은 버전 `1` 노트 배치 재암호화**:
   - `rotatedCount === 0`이 될 때까지 대상 `DATABASE_URL`에 대해 `NotesService.reencryptPublicNotesBatch(1, 100)`을 호출하는 운영자 스크립트를 실행합니다.
   - SQL로 확인: `SELECT count(*) FROM notes WHERE encryption_mode = 1 AND key_version = 1;` 결과가 `0`인지 확인합니다.
4. **이전 키 폐기**:
   - Workers Secret `PUBLIC_ENCRYPTION_KEYS`를 `"2:<NEW_KEY>"`로 업데이트하고 배포합니다.
5. **침해된 키 복구**:
   - 즉시 버전 `N+1`로 교체하고 모든 활성 공개 노트를 재암호화한 뒤 침해된 키를 제거합니다. 침해된 키로 암호화되어 이전에 유출되었을 수 있는 공개 노트 암호문은 노출된 것으로 간주합니다(키 모드 및 비밀번호 모드 노트는 영향을 받지 않습니다).

## 6. 악용 신고 처리 및 계정 없는 제재 삭제 절차

Scripta에는 사용자 계정이 없으며 키/비밀번호 모드 노트에 대한 백도어나 서버 측 복호화 기능을 절대 제공하지 않으므로 다음 절차를 따릅니다:

1. 운영자는 PostgreSQL에서 미처리 신고를 직접 확인합니다:
   ```sql
   SELECT id, slug, reason, details, created_at
   FROM abuse_reports
   WHERE status = 'open'
   ORDER BY created_at ASC
   LIMIT 50;
   ```
2. 신고된 노트가 이용약관을 위반하는 경우 `NotesService.removeNoteByOperator(slug, 365)`를 사용하여 제거하거나(`notes`에서 삭제하고 `slug_tombstones`에 365일 `'removed'` 행을 삽입하는 동등한 원자적 SQL 실행), 이후 신고 상태를 `status = 'actioned'`로 표시합니다.
3. 클라이언트 암호화 노트에 대해 무차별 대입을 시도하거나 우회 도구를 구축해서는 절대 안 됩니다.

## 7. Cron 정리 모니터링

Cloudflare Cron Trigger(`*/15 * * * *`)는 `runScheduledCleanup`(`apps/api/src/scheduled.ts`)을 실행하여 호출당 최대 5,000개의 만료된 노트(10 배치 × 500)를 영구 삭제하고 만료된 툼스톤을 정리합니다. Cloudflare 대시보드 -> Workers -> Logs / Triggers에서 Cron 실행 상태를 모니터링하세요.
