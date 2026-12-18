# Contributing to Scripta

Follow the [local development setup](README.md#quick-start-local-development) to run
Scripta. Run the [checks relevant to your change](README.md#testing--verification)
before opening a pull request against `main`.

## Test coverage

Run `pnpm test:coverage` to measure coverage locally across the Vitest `unit`,
`web`, `integration`, and `security` projects, and open `coverage/index.html` to
browse the report. Run `pnpm test:e2e:coverage` to build the sourcemapped web
bundle (`apps/web/dist-coverage/`) and collect Chromium V8 coverage from the
Playwright E2E suite in `coverage/e2e/lcov.info`. CI uploads coverage for each
project and E2E to [Codecov](https://codecov.io/gh/mksdr/Scripta) as separate
flags, and Codecov comments on pull requests that change coverage. Aim to cover
the lines you change; Codecov targets 80% project and patch coverage.

## Commit messages

Use [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/) for each
commit in your pull request. The scope is optional.

- `feat(api): add note export` adds a feature and leads to a minor release.
- `fix: preserve draft text` fixes a bug and leads to a patch release.
- `feat(api)!: change the note response` signals a breaking change and leads to a
  major release. A `BREAKING CHANGE:` footer also works.
- `docs: explain note export` and `chore: update CI dependencies` describe changes
  that do not trigger a release by themselves.

Use the same format for the PR title because GitHub uses it as the default squash
commit title. Reflect the change with the largest version bump in the PR title.
Use `!` for a breaking change, `feat` for a new feature, or `fix` for a bug fix.

The **Conventional Commits** check reports an invalid PR title and the SHA of each
non-merge commit with an invalid message. Edit the title or push the corrected
commits to rerun the check. In the PR description, summarize what changed, how
you verified it, and any migration steps users need for a breaking change.
