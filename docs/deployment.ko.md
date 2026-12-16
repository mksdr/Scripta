# 배포 가이드 (Cloudflare Workers + Neon PostgreSQL)

Scripta는 엄격한 환경 분리를 유지하면서 초기 운영 시 무료 티어를 목표로 **Cloudflare Workers (Workers Static Assets 포함)** 및 **Neon PostgreSQL**에 깔끔하게 배포되도록 설계되었습니다.

> **중요**: `development`, `test`, `staging`, `production` 간에 데이터베이스나 `PUBLIC_ENCRYPTION_KEYS`를 절대 공유하지 마세요. 실제 서비스 배포 전 항상 Cloudflare 및 Neon 공식 문서에서 최신 무료 티어 할당량을 확인하세요.

## 1. 환경 구성

| 환경            | Worker 이름              | 데이터베이스                        | 시크릿                                 |
| :-------------- | :----------------------- | :---------------------------------- | :------------------------------------- |
| **로컬 개발**   | 로컬 Node / Wrangler dev | 내장 PGlite (또는 로컬 Neon 브랜치) | `.dev.vars` / `.env` (gitignored)      |
| **테스트 (CI)** | Vitest / 로컬 Node E2E   | 일시적 인메모리 PGlite              | 테스트 설정의 더미 테스트 키           |
| **스테이징**    | `scripta-staging`        | 전용 Neon `staging` 브랜치/DB       | 별도 스테이징 `PUBLIC_ENCRYPTION_KEYS` |
| **프로덕션**    | `scripta-production`     | 전용 Neon `production` DB           | 고유 프로덕션 `PUBLIC_ENCRYPTION_KEYS` |

## 2. Neon PostgreSQL 준비

1. `staging`과 `production`용 브랜치/데이터베이스가 분리된 Neon 프로젝트를 생성합니다.
2. 풀링/직접 SSL 연결 문자열(`?sslmode=require`)을 복사합니다.
3. 추적 중인 Drizzle SQL 마이그레이션을 적용합니다:
   ```bash
   DATABASE_URL="postgresql://user:pass@ep-staging.neon.tech/scripta?sslmode=require" pnpm db:migrate
   ```

## 3. 공개 모드 암호화 키 생성

**환경별로** 암호학적으로 안전한 32바이트 무작위 Base64URL 키를 생성합니다:

```bash
node -e "console.log('1:' + Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url'))"
```

## 4. Cloudflare Workers Secrets 구성

Wrangler로 인증한 뒤(`pnpm --filter @scripta/api exec wrangler login`) 환경별로 시크릿을 설정합니다. `wrangler.jsonc`에는 시크릿을 절대 커밋하지 마세요:

### 스테이징

```bash
pnpm --filter @scripta/api exec wrangler secret put DATABASE_URL --env staging
pnpm --filter @scripta/api exec wrangler secret put PUBLIC_ENCRYPTION_KEYS --env staging
```

### 프로덕션

```bash
pnpm --filter @scripta/api exec wrangler secret put DATABASE_URL --env production
pnpm --filter @scripta/api exec wrangler secret put PUBLIC_ENCRYPTION_KEYS --env production
```

커스텀 도메인에 배포하는 경우 선택적으로 `wrangler.jsonc`의 해당 환경 `vars` 아래에 `ALLOWED_ORIGIN`을 구성할 수 있습니다(기본적으로 동일 출처 요청은 자동 허용되며 임의의 교차 출처 요청은 차단됩니다).

## 5. GitHub Actions CI/CD 자동화

Scripta는 Neon 마이그레이션과 Cloudflare Workers 배포를 자동화하는 두 개의 GitHub Actions 배포 워크플로와 공용 액션([.github/actions/deploy-cloudflare-neon/action.yml](../.github/actions/deploy-cloudflare-neon/action.yml))을 제공합니다:

| 워크플로                                                            | 트리거                                                                                | 동작                                                                                                                                                               |
| :------------------------------------------------------------------ | :------------------------------------------------------------------------------------ | :----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [deploy-staging.yml](../.github/workflows/deploy-staging.yml)       | `main` 푸시에 대한 `CI` 성공 완료(`workflow_run`) 또는 수동 실행(`workflow_dispatch`) | 빌드 및 보안 번들 검사 -> `staging` Neon `pnpm db:migrate` -> `scripta-staging` 배포 -> 헬스·헤더·크롤링 정책 검증                                                 |
| [deploy-production.yml](../.github/workflows/deploy-production.yml) | GitHub Release 발행(`release: published`) 또는 수동 실행(`workflow_dispatch`)         | 전체 `CI` 재검증(`workflow_call`) -> `production` 환경 수동 승인 대기 -> `production` Neon 마이그레이션 -> `scripta-production` 배포 -> 헬스·헤더·크롤링 정책 검증 |

### GitHub Environments 구성

저장소 **Settings -> Environments**에서 `staging` 및 `production` 환경을 각각 생성합니다:

- **`staging` 환경**:
  - **Deployment branches and tags**: `main` 브랜치로 제한 권장.
- **`production` 환경**:
  - **Required reviewers**: 프로덕션 배포 전 수동 승인을 위해 필수 검토자 활성화.
  - **Deployment branches and tags**: `v*` 태그(필요 시 `main` 포함)로 제한 권장.

각 환경의 **Environment secrets**에 아래 시크릿을 환경별로 분리해 등록합니다 (`DATABASE_URL`은 절대 Repository secret으로 공유하지 마세요):

| 시크릿 / 변수           | 구분               | 설명                                                                                                                                                                                        |
| :---------------------- | :----------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `DATABASE_URL`          | Environment secret | 해당 환경 전용 Neon PostgreSQL 연결 문자열(`?sslmode=require`). `drizzle-kit migrate` 실행에만 사용되며 Neon의 **직접(비풀링, direct) 연결 문자열** 사용을 권장합니다.                      |
| `CLOUDFLARE_API_TOKEN`  | Environment secret | 최소 권한 Cloudflare API 토큰 (`Account > Workers Scripts: Edit`, `Account > Account Settings: Read`, 프로덕션 커스텀 도메인용 `Zone > Workers Routes: Edit`, `User > User Details: Read`). |
| `CLOUDFLARE_ACCOUNT_ID` | Environment secret | Cloudflare Account ID.                                                                                                                                                                      |
| `DEPLOY_URL` _(선택)_   | Environment var    | 배포 후 헬스체크 대상 URL을 명시적으로 지정할 때 사용합니다(미설정 시 Wrangler 배포 출력에서 자동 추출, 프로덕션 기본값 `https://scripta.mksdr.bid`).                                       |

> **런타임 시크릿 분리 원칙**: `PUBLIC_ENCRYPTION_KEYS` 및 Cloudflare Worker 런타임용 `DATABASE_URL`은 GitHub Secrets에 보관하지 않고 Cloudflare Workers Secrets(4절)에서 직접 관리합니다. `wrangler deploy`는 `wrangler.jsonc`의 `vars`에 없는 기존 Cloudflare Workers Secrets를 유지합니다.
>
> **Release Please 자동 프로덕션 트리거 참고**: GitHub Actions는 기본 `GITHUB_TOKEN`으로 생성된 릴리스에서 후속 `release` 워크플로를 트리거하지 않습니다. Release Please가 릴리스를 발행할 때 `deploy-production.yml`이 자동으로 시작되게 하려면 [release.yml](../.github/workflows/release.yml)이 사용하는 `vars.RELEASE_APP_CLIENT_ID`와 `secrets.RELEASE_APP_PRIVATE_KEY`를 구성하세요. 미구성 상태에서도 **Actions -> Deploy Production -> Run workflow**에서 릴리스 태그(`v*`)를 선택해 수동 배포할 수 있습니다.

## 6. 수동 빌드 및 배포

### 스테이징 배포

```bash
# 1. 프론트엔드 정적 자산 빌드 및 Worker 번들 검증
pnpm build

# 2. 스테이징에 배포
pnpm --filter @scripta/api exec wrangler deploy --env staging

# 3. 헬스 엔드포인트 확인
curl -i https://<your-staging-domain>/api/v1/health
```

### 프로덕션 배포 체크리스트

- [ ] 모든 CI 검사 통과 (`format:check`, `lint`, `typecheck`, `unit`, `integration`, `build`, `security`, `e2e`)
- [ ] 프로덕션 Neon 마이그레이션 적용 완료 (`pnpm db:migrate`)
- [ ] Cloudflare Secrets에 고유한 프로덕션 `DATABASE_URL` 및 `PUBLIC_ENCRYPTION_KEYS` 확인
- [ ] Cloudflare DNS에서 HTTPS Strict SSL/TLS가 활성화된 커스텀 도메인 바인딩
- [ ] 배포: `pnpm --filter @scripta/api exec wrangler deploy --env production`
- [ ] 응답 헤더 확인 (`Content-Security-Policy`, `Strict-Transport-Security`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`)
- [ ] Cloudflare Workers 대시보드 -> Triggers에서 Cron Trigger(`*/15 * * * *`) 활성 상태 확인

## 7. 사이트 메타데이터 검증

- 프로덕션에서 `robots.txt`의 허용 목록과 사이트맵 URL을 확인합니다. 홈, About, Privacy, Security, Terms 페이지에 robots 메타 태그나 `X-Robots-Tag` 헤더가 없는지 확인하고, 사이트맵에 정확히 해당 페이지들만 나열되어 있는지 점검합니다.
- 노트, API 응답, Report 페이지 및 `openapi.json`에서 `X-Robots-Tag: noindex, nofollow`가 반환되는지 확인합니다. 스테이징에서는 공식 페이지와 정적 파일에서도 동일한 헤더가 반환되는지, 그리고 `robots.txt`가 모든 크롤링을 차단하는지 확인합니다.
- `apps/web/public/.well-known/security.txt`의 `Expires` 날짜 이전에 보안 제보 연락처를 확인하고, 게시 시점으로부터 1년 미만의 새로운 UTC 만료일을 설정한 뒤 재배포합니다. 배포 후 공개 파일을 확인하세요.

## 8. 무료 티어 최적화 참고 사항

- **Cloudflare Workers Static Assets**: 프로덕션에서는 API 라우트, 5개의 공식 페이지 및 `robots.txt`를 제외하고 정적 자산을 직접 제공합니다. 스테이징에서는 색인 정책을 강제하기 위해 모든 요청에서 Worker가 먼저 실행됩니다.
- **Cloudflare 네이티브 Rate Limiting**: 플랫폼이 지원하는 10초/60초 주기 중 `period: 60`을 사용하며, Worker의 슬라이딩 윈도우 시간당 제한과 결합하여 동작합니다.
- **Neon 스토리지 가드**: 기본값 `MAX_TOTAL_STORAGE_BYTES=419430400`(약 400 MiB)은 Neon의 512 MiB 무료 티어 스토리지 한도 아래에서 안전 여유분을 제공합니다.
