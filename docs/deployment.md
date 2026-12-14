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

## 5. Build and Deploy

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

## 6. Free-Tier Alignment Notes

- **Cloudflare Workers Static Assets**: Static SPA assets are served without consuming Worker CPU quota except for `/api/*` (`run_worker_first: ["/api/*"]`).
- **Cloudflare Native Rate Limiting**: Uses `period: 60` (the platform-supported 10s/60s period) combined with the Worker's sliding-window hourly guard.
- **Neon Storage Guard**: Default `MAX_TOTAL_STORAGE_BYTES=419430400` (~400 MiB) provides a safety margin under Neon's 512 MiB free-tier storage limit.
