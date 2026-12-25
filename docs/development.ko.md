# 로컬 개발 가이드

## 사전 요구 사항

- **Node.js 26.15.1 이상** ([`package.json`](../package.json)의 `engines.node` 참고)
- **pnpm 10+** (`packageManager`가 `pnpm@12.29.0`으로 고정됨)

CI 및 배포 빌드와 같은 환경을 사용하려면 [`.node-version`](../.node-version)에 지정된 버전을 설치하세요. Renovate가 이 파일을 갱신하며, 최소 지원 버전 변경은 관리자가 별도로 검토합니다.

## 설치

```bash
pnpm install
```

참고: pnpm v12는 라이프사이클 빌드 스크립트 승인을 강제합니다(`pnpm-workspace.yaml`에서 `esbuild`와 `workerd`만 허용).

## 로컬 실행 (클라우드 설정 불필요)

Scripta는 내장 PostgreSQL(`PGlite`)을 사용하는 로컬 Node.js 개발 서버(`apps/api/src/dev-server.ts`)를 포함하고 있으며, `DATABASE_URL`이 설정되지 않은 경우 시작 시 추적 중인 모든 Drizzle SQL 마이그레이션을 자동으로 적용합니다.

```bash
# 터미널 1 — http://127.0.0.1:8787 에서 API 서버 시작
pnpm dev:api

# 터미널 2 — http://localhost:5173 에서 Vite React 개발 서버 시작
pnpm dev:web
```

Vite가 `/api/*` 요청을 `http://127.0.0.1:8787`로 직접 프록시하므로 브라우저는 엄격한 동일 출처(same-origin)를 유지합니다.

### Neon 또는 Wrangler 환경으로 로컬 실행

1. `.env.example`을 `apps/api/.dev.vars`로 복사하고 `DATABASE_URL`과 `PUBLIC_ENCRYPTION_KEYS`를 입력합니다.
2. Workers Static Assets가 `apps/web/dist`를 제공할 수 있도록 `apps/web`을 빌드합니다(`pnpm --filter @scripta/web build`).
3. Cron 테스트가 활성화된 상태로 Wrangler 로컬 개발 서버를 실행합니다:
   ```bash
   pnpm dev:worker
   # Cron 핸들러 수동 트리거:
   curl "http://localhost:8787/cdn-cgi/local/scheduled"
   ```

## 테스트 및 품질 검사 실행

```bash
pnpm format:check     # Prettier 포맷팅 검사
pnpm lint             # 전체 워크스페이스 ESLint + FE/BE 경계 검사
pnpm typecheck        # 전체 워크스페이스 TypeScript strict 모드 검사
pnpm test:unit        # 프로토콜 및 암호화 유닛 테스트 + 고정된 v1 테스트 벡터
pnpm test:integration # REST API + 실제 PostgreSQL 마이그레이션 테스트 (PGlite)
pnpm build            # 웹 SPA 빌드 + Wrangler Worker 드라이런 번들
pnpm test:security    # 악성 Markdown/XSS, 전송 기밀성, 번들 격리 검사
pnpm test:e2e         # Playwright E2E (데스크톱 Chrome·Firefox·WebKit 및 Pixel 7 모바일 Chrome)
```

로컬에서 E2E 스위트를 실행하기 전에 Playwright 브라우저를 설치하세요. E2E 서버가 제공할 프로덕션 웹 번들도 빌드해야 합니다.

```bash
pnpm exec playwright install chromium firefox webkit
pnpm --filter @scripta/web build
pnpm test:e2e
```

Linux에서 시스템 의존성이 누락되면 설치 명령에 `--with-deps`를 추가하세요. `pnpm test:e2e --project=firefox` 또는 `pnpm test:e2e --project=webkit`으로 특정 프로젝트를 실행할 수 있습니다. `pnpm test:e2e:coverage`는 별도의 웹 번들을 빌드하고 데스크톱·모바일 Chrome에서 V8 커버리지를 수집합니다.

## 새 언어 또는 UI 로케일 추가

- **CodeMirror 언어**: [packages/protocol/src/constants.ts](../packages/protocol/src/constants.ts)의 `SUPPORTED_LANGUAGES`와 `LANGUAGE_METADATA`에 언어 ID를 추가한 뒤, [apps/web/src/editor/languages.ts](../apps/web/src/editor/languages.ts)에 동적 `import()` 분기를 추가합니다.
- **UI 로케일 (i18n)**: 모든 영어 UI 문자열은 [apps/web/src/i18n/en.ts](../apps/web/src/i18n/en.ts)에 중앙 집중화되어 있습니다. `ko.ts`와 같은 추가 로케일은 컴포넌트를 재구성하지 않고 `Messages`를 구현하여 추가할 수 있습니다.
