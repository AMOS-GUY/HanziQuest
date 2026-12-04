# M20 Gate 3: staging provisioning package

**Status: prepared, awaiting the owner.** Nothing was configured, no secret was added and no
workflow was dispatched.

This package reuses the M11 architecture (`docs/M11_STAGING_ARCHITECTURE.md`,
`M11_STAGING_CONFIGURATION.md`, `M11_STAGING_ACCEPTANCE.md`, `M11_STAGING_OPERATIONS.md`,
`DEPLOYMENT.md`, `ROLLBACK.md`). No defect was found in that architecture, so it isn't redesigned.

## Verified current state (2026-11-30, GitHub API, read only)

| Item                               | State                                                                                                                                                                                         | Consequence                                                                                                           |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| GitHub environment `staging`       | **Exists** (created 2026-11-11)                                                                                                                                                               | —                                                                                                                     |
| Its protection rules               | **None.** No required reviewers, and no deployment-branch policy.                                                                                                                             | M11 approval step 3 is **not done**.                                                                                  |
| Its secrets and variables          | **None**                                                                                                                                                                                      | A dispatch today fails at `_deploy.yml`'s "Missing secrets" preflight, which is safe.                                 |
| GitHub environment `production`    | **Doesn't exist**                                                                                                                                                                             | `deploy.yml` would auto-create it **unprotected** if dispatched. Its own header warns: protect before adding secrets. |
| Repository-level Actions secrets   | None                                                                                                                                                                                          | —                                                                                                                     |
| `deploy-staging.yml`, `deploy.yml` | `workflow_dispatch` only, through `_deploy.yml` (`workflow_call`)                                                                                                                             | No automatic deploys (D-050, D-055)                                                                                   |
| `backup.yml`                       | `workflow_dispatch`, **default `staging`**. The schedule is commented out; it would back up production.                                                                                       | Safe default                                                                                                          |
| Deploy safeguards in `_deploy.yml` | missing-secrets preflight; production needs the same SHA green on staging; migrates with the direct URL before the hook; after deploy, checks that `/api/health` reports the target `APP_ENV` | Isolation by identity, not just by URL                                                                                |
| Database guard                     | `DeploymentMarker` row must match `APP_ENV`, else readiness is 503 (D-054); `db:environment` guards and marks, never changes                                                                  | A production backup restored into staging serves 503                                                                  |
| Runs so far                        | 0 for every deploy and backup workflow                                                                                                                                                        | —                                                                                                                     |

## Owner steps

These are in order. Steps 1 to 7 are M11's, with the protection details made explicit.

### 1. Protect the `staging` environment **before** adding any secret

GitHub → Settings → Environments → `staging`:

- **Required reviewers:** add yourself (the owner). Tick **Prevent self-review** only if a second
  reviewer exists; otherwise leave it off, or you can't approve your own deploys.
- **Deployment branches and tags:** choose **Selected branches and tags** and add `main` only.
- **Allow administrators to bypass configured protection rules:** **off** (M11 step 3).
- **Wait timer:** optional, 0.

**Check:** the environment page lists one required reviewer and the branch rule `main`.

### 2. Create the `production` environment now, protected, with no secrets

This prevents `deploy.yml` from ever auto-creating an unprotected one. Use the same settings as
step 1. Add no secrets until production is approved, which isn't part of M20.

### 3. Provision the staging database (Neon Free, M11 steps 1 and 2)

- **Create the project:** a **separate** Neon project, `hanziquest-staging`. Never a branch of a
  production project.
- **Compute limit:** maximum compute 0.25 CU.
- **Region:** the one closest to the chosen Render region. It can't be changed later.
- **The two connection strings:** keep the pooled URL for the app and the direct URL for
  migrations and backups. The direct URL needs `sslaccept=strict` for the Prisma CLI.
- **Where they live locally:** in `.env.staging.local` only, never in `.env`. That file is
  git-ignored and read only by `npm run staging:*`.

### 4. Generate the staging `age` key pair on your machine (M11 step 2)

```powershell
age-keygen -o hanziquest-staging-backup.key
```

- **Store the private key offline in two places.** It never goes into GitHub.
- **The public recipient** (the `age1…` line) becomes `BACKUP_AGE_RECIPIENT`.
- **Separation:** this key is staging-only. Production gets its own pair later.

### 5. Create the Render service from `render.staging.yaml` (Free; M11 step 4)

Enter the values from `M11_STAGING_CONFIGURATION.md` "Variables":

- `APP_ENV=staging`;
- a freshly generated `AUTH_SECRET`, never reused from anywhere;
- the Neon **pooled** URL;
- `REGISTRATION_MODE=invite`;
- `PASSWORD_RESET_LINKS` left **unset** (off, D-047).

**Auto-deploy stays off** (D-055).

### 6. Add the staging secrets to the GitHub `staging` environment (M11 step 5)

Add these in the **environment**, not the repository:

- `DIRECT_DATABASE_URL`;
- `DEPLOY_HOOK_URL`;
- `APP_URL`;
- `BACKUP_AGE_RECIPIENT`.

**Never reuse a value across environments.**

### 7. First deploy and acceptance (M11 steps 6 and 7)

This needs **separate explicit approval** (Gate 8).

1. Dispatch `deploy-staging.yml` for the current `main` SHA.
2. Approve it as the reviewer.
3. Seed the staging admin with `SEED_TARGET`, and confirm the marker matches.
4. Create a one-day acceptance invite.
5. Run `npm run test:staging` over https.
6. Run `backup.yml` with `environment=staging`.

## Isolation checklist (to confirm at step 7)

- [ ] **Database:** a separate Neon project, whose marker is `staging`.
- [ ] **Readiness:** `/api/health` shows `environment: staging` and `migrations: ok`.
- [ ] **Secrets:** unique to `staging`, with no repository-level secrets.
- [ ] **Email:** none. The app sends no email; reset links are staff-issued, on for staging only (D-089).
- [ ] **External services:** the only outbound call is optional error reporting. When
      `SENTRY_DSN` is set, errors go to a Sentry-compatible endpoint through its HTTP API, with no
      SDK (`lib/monitoring/report.ts`, D-031).
  - **Staging:** leave `SENTRY_DSN` unset, or use a **staging-only** project's DSN, never the
    production one.
  - **Otherwise:** no payment, analytics or paid APIs.
- [ ] **Storage:** no object storage is used.
- [ ] **Data:** synthetic only (D-054, D-056). Never copy production data.
- [ ] **Registration:** invite-only (D-041).

## Cost

|                                       | Status                                                                                                                                                 |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Render Free and Neon Free, $0 a month | **Historical estimate** from the official pages read on 2026-11-11 (M11). **Not re-verified in M20.** Recheck both pricing pages at step 3 and step 5. |
| GitHub Actions minutes                | Within the plan's allowance (estimate). Without a payment method, workflows stop rather than bill.                                                     |

## Rollback

Follow `ROLLBACK.md`.

- **App:** redeploy the previous SHA with `deploy-staging.yml`.
- **Migrations:** they are expand-only, so the old code runs on the new schema.
- **Data:** staging data is synthetic. Recreate and re-seed it, about 30 minutes
  (`M11_STAGING_OPERATIONS.md` "Resetting staging").
- **Cancelling** (`M11_STAGING_ARCHITECTURE.md`):
  - delete the Render service;
  - delete the Neon project;
  - delete the `staging` environment, which removes its secrets.
