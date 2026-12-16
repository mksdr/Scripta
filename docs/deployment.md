# Deployment Guide (Cloudflare Workers + Neon PostgreSQL)

Scripta is architected to deploy cleanly on **Cloudflare Workers (with Workers Static Assets)** and **Neon PostgreSQL**, targeting their free tiers for initial operation while maintaining strict environment separation.

> **Important**: Never share databases or `PUBLIC_ENCRYPTION_KEYS` across `development`, `test`, `staging`, and `production`. Always verify current Cloudflare and Neon free-tier quotas in their official documentation before going live.

## 1. Environments

| Environment           | Worker Name               | Database                               | Secrets                                    |
| :-------------------- | :------------------------ | :------------------------------------- | :----------------------------------------- |
| **Local Development** | Local Node / Wrangler dev | Embedded PGlite (or local Neon branch) | `.dev.vars` / `.env` (gitignored)          |
| **Testing (CI)**      | Vitest / Local Node E2E   | Ephemeral in-memory PGlite             | Dummy test key in test config              |
| **Staging**           | `scripta-staging`         | Dedicated Neon `staging` branch/DB     | Separate staging `PUBLIC_ENCRYPTION_KEYS`  |
| **Production**        | `scripta-production`      | Dedicated Neon `production` DB         | Unique production `PUBLIC_ENCRYPTION_KEYS` |

## 2. Prepare Neon PostgreSQL

1. Create a Neon project with separate branches/databases for `staging` and `production`.
2. Copy the pooled/direct SSL connection string (`?sslmode=require`).
3. Apply tracked Drizzle SQL migrations:
   ```bash
   DATABASE_URL="postgresql://user:pass@ep-staging.neon.tech/scripta?sslmode=require" pnpm db:migrate
   ```

## 3. Generate Public Mode Encryption Keys

Generate a cryptographically random 32-byte Base64URL key **per environment**:

```bash
node -e "console.log('1:' + Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url'))"
```

## 4. Configure Cloudflare Workers Secrets

Authenticate with Wrangler (`pnpm --filter @scripta/api exec wrangler login`) and set secrets per environment—never commit secrets to `wrangler.jsonc`:

### Staging

```bash
pnpm --filter @scripta/api exec wrangler secret put DATABASE_URL --env staging
pnpm --filter @scripta/api exec wrangler secret put PUBLIC_ENCRYPTION_KEYS --env staging
```

### Production

```bash
pnpm --filter @scripta/api exec wrangler secret put DATABASE_URL --env production
pnpm --filter @scripta/api exec wrangler secret put PUBLIC_ENCRYPTION_KEYS --env production
```

Optionally configure `ALLOWED_ORIGIN` in `wrangler.jsonc` under the environment's `vars` if deploying under a custom domain (by default, same-origin requests are automatically permitted and arbitrary cross-origin requests are blocked).

## 5. GitHub Actions CI/CD Automation

Scripta provides two deployment workflows backed by a shared composite action ([.github/actions/deploy-cloudflare-neon/action.yml](../.github/actions/deploy-cloudflare-neon/action.yml)) to automate Neon PostgreSQL migrations and Cloudflare Workers deployments:

| Workflow                                                            | Trigger                                                                               | Flow                                                                                                                                                                                         |
| :------------------------------------------------------------------ | :------------------------------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [deploy-staging.yml](../.github/workflows/deploy-staging.yml)       | Successful `CI` run on a `main` push (`workflow_run`) or manual (`workflow_dispatch`) | Build & bundle security checks -> `staging` Neon `pnpm db:migrate` -> deploy `scripta-staging` -> verify health, security headers, and crawl policy                                          |
| [deploy-production.yml](../.github/workflows/deploy-production.yml) | Published GitHub Release (`release: published`) or manual (`workflow_dispatch`)       | Full `CI` verification (`workflow_call`) -> `production` environment approval gate -> `production` Neon migration -> deploy `scripta-production` -> verify health, headers, and crawl policy |

### Configure GitHub Environments

Create separate `staging` and `production` environments under **Settings -> Environments**:

- **`staging` environment**:
  - **Deployment branches and tags**: Restrict to the `main` branch.
- **`production` environment**:
  - **Required reviewers**: Enable manual approval before production migrations and deployments execute.
  - **Deployment branches and tags**: Restrict to `v*` tags (and `main` if manual deployments from `main` are needed).

Configure the following secrets **per environment** under **Environment secrets** (never store `DATABASE_URL` as a shared repository secret):

| Secret / Variable         | Scope              | Description                                                                                                                                                                                            |
| :------------------------ | :----------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`            | Environment secret | Environment-specific Neon PostgreSQL connection string (`?sslmode=require`). Used exclusively for `pnpm db:migrate`; Neon recommends a **direct (unpooled)** connection string for Drizzle migrations. |
| `CLOUDFLARE_API_TOKEN`    | Environment secret | Least-privilege Cloudflare API token (`Account > Workers Scripts: Edit`, `Account > Account Settings: Read`, `Zone > Workers Routes: Edit` for the custom domain zone, `User > User Details: Read`).   |
| `CLOUDFLARE_ACCOUNT_ID`   | Environment secret | Cloudflare Account ID.                                                                                                                                                                                 |
| `DEPLOY_URL` _(optional)_ | Environment var    | Optional explicit base URL override for post-deploy verification (auto-detected from Wrangler deploy output when omitted; defaults to `https://scripta.mksdr.bid` for production).                     |

> **Runtime Secret Separation**: `PUBLIC_ENCRYPTION_KEYS` and the Worker runtime `DATABASE_URL` remain managed directly in Cloudflare Workers Secrets (Section 4) and are never stored in GitHub Secrets. `wrangler deploy` preserves existing Workers Secrets that are not declared in `wrangler.jsonc` `vars`.
>
> **Release Please Auto-Trigger Note**: GitHub Actions does not trigger downstream `release` workflows for releases created with the default `GITHUB_TOKEN`. Configure `vars.RELEASE_APP_CLIENT_ID` and `secrets.RELEASE_APP_PRIVATE_KEY` (used by [release.yml](../.github/workflows/release.yml)) to automatically trigger `deploy-production.yml` on published releases. Without them, run **Actions -> Deploy Production -> Run workflow** manually against the published `v*` tag.

## 6. Manual Build and Deploy

### Staging Rollout

```bash
# 1. Build frontend static assets and validate Worker bundle
pnpm build

# 2. Deploy to staging
pnpm --filter @scripta/api exec wrangler deploy --env staging

# 3. Verify health endpoint
curl -i https://<your-staging-domain>/api/v1/health
```

### Production Rollout Checklist

- [ ] All CI checks green (`format:check`, `lint`, `typecheck`, `unit`, `integration`, `build`, `security`, `e2e`)
- [ ] Production Neon migrations applied (`pnpm db:migrate`)
- [ ] Unique production `DATABASE_URL` and `PUBLIC_ENCRYPTION_KEYS` verified in Cloudflare Secrets
- [ ] Custom domain bound with HTTPS Strict SSL/TLS enabled in Cloudflare DNS
- [ ] Deploy: `pnpm --filter @scripta/api exec wrangler deploy --env production`
- [ ] Verify response headers (`Content-Security-Policy`, `Strict-Transport-Security`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`)
- [ ] Verify Cron Trigger (`*/15 * * * *`) appears active in Cloudflare Workers Dashboard -> Triggers

## 7. Verify Site Metadata

- On production, check `robots.txt` for the allowlist and sitemap URL. Verify that the home, About, Privacy, Security, and Terms pages have neither a robots meta tag nor an `X-Robots-Tag` header. Check that the sitemap lists exactly those pages.
- Verify `X-Robots-Tag: noindex, nofollow` on a note, an API response, the Report page, and `openapi.json`. On staging, verify the same header on official pages and static files, and confirm `robots.txt` disallows all crawling.
- Before the `Expires` date in `apps/web/public/.well-known/security.txt`, verify the security reporting contact, set a new UTC expiry less than a year from publication, and redeploy. Check the public file after deployment.

## 8. Free-Tier Alignment Notes

- **Cloudflare Workers Static Assets**: Production serves static assets directly except for API routes, the five official pages, and `robots.txt`. Staging runs the Worker first for every request to enforce its indexing policy.
- **Cloudflare Native Rate Limiting**: Uses `period: 60` (the platform-supported 10s/60s period) combined with the Worker's sliding-window hourly guard.
- **Neon Storage Guard**: Default `MAX_TOTAL_STORAGE_BYTES=419430400` (~400 MiB) provides a safety margin under Neon's 512 MiB free-tier storage limit.
