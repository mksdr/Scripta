# Scripta 기여 가이드

Scripta를 실행하려면 [로컬 개발 설정](README.ko.md#빠른-시작-로컬-개발)을 따르세요. `main` 브랜치로 Pull Request를 열기 전에 [변경 사항과 관련된 검증 항목](README.ko.md#테스트-및-검증)을 실행해야 합니다.

## 테스트 커버리지

로컬에서 Vitest `unit`, `web`, `integration`, `security` 프로젝트의 커버리지를 측정하려면 `pnpm test:coverage`를 실행하고, `coverage/index.html`에서 리포트를 확인하세요. Playwright E2E 브라우저 커버리지를 측정하려면 `pnpm test:e2e:coverage`를 실행하면 소스맵이 포함된 웹 번들(`apps/web/dist-coverage/`)을 빌드하고 Chromium V8 커버리지를 `coverage/e2e/lcov.info`에 생성합니다. CI는 각 Vitest 프로젝트와 E2E 커버리지를 별도 플래그로 [Codecov](https://codecov.io/gh/mksdr/Scripta)에 업로드하며, Codecov는 커버리지가 바뀐 Pull Request에 코멘트를 남깁니다. 변경한 코드는 테스트로 커버해 주세요. Codecov의 프로젝트 및 패치(patch) 커버리지 목표는 80%입니다.

## 커밋 메시지

Pull Request의 각 커밋에는 [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/) 형식을 사용하세요. 스코프(scope)는 선택 사항입니다.

- `feat(api): add note export` — 새로운 기능을 추가하며 마이너(minor) 릴리스로 이어집니다.
- `fix: preserve draft text` — 버그를 수정하며 패치(patch) 릴리스로 이어집니다.
- `feat(api)!: change the note response` — 호환성이 깨지는 변경(breaking change)을 나타내며 메이저(major) 릴리스로 이어집니다. `BREAKING CHANGE:` 푸터(footer)도 사용할 수 있습니다.
- `docs: explain note export` 및 `chore: update CI dependencies` — 자체적으로 릴리스를 트리거하지 않는 변경 사항을 설명합니다.

GitHub이 PR 제목을 기본 스쿼시(squash) 커밋 제목으로 사용하므로, PR 제목에도 동일한 형식을 사용하세요. PR 제목에는 가장 큰 버전 증가에 해당하는 변경 유형을 반영합니다. 호환성이 깨지는 변경에는 `!`, 새 기능에는 `feat`, 버그 수정에는 `fix`를 사용합니다.

**Conventional Commits** 검사는 유효하지 않은 PR 제목과 유효하지 않은 메시지를 가진 각 비병합(non-merge) 커밋의 SHA를 보고합니다. 제목을 수정하거나 커밋 메시지를 고쳐 푸시하면 검사가 다시 실행됩니다. PR 설명에는 변경된 내용, 검증 방법, 그리고 호환성이 깨지는 변경이 있는 경우 사용자에게 필요한 마이그레이션 단계를 요약해 주세요.
