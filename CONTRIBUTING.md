# Contributing to Scripta

Follow the [local development setup](README.md#quick-start-local-development) to run
Scripta. Run the [checks relevant to your change](README.md#testing--verification)
before opening a pull request against `main`.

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
