# Developer onboarding

A checklist for a new developer collaborator. Day-to-day conventions are in `CONTRIBUTING.md`.
Agents also follow `CLAUDE.md`.

**The principle:** GitHub access decides what code you can propose. Roles inside the app decide
what someone can do in a running HanziQuest. They stay separate. There's no "developer" role in
the app.

## A. Owner checklist (before day-to-day work)

| #   | Item                            | What to do                                                                                                                                                                                              |
| --- | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A1  | Repository permission           | **Write.** Never admin or maintain.                                                                                                                                                                     |
| A2  | Protect `main`                  | Activate the `main-checks` and `main-review` rulesets (`docs/BRANCH_PROTECTION.md`): PR required, CI required, no force-push or deletion. Use 1 approval, to match "one review, then the owner merges". |
| A3  | Owner review of sensitive paths | `CODEOWNERS` for `.github/`, `src/proxy.ts`, `src/lib/auth/`, `src/lib/env.ts`, `prisma/`, `prisma.config.ts`, `src/features/`, `package.json` and `content/`, with code-owner review on.               |
| A4  | Protect deploys and secrets     | `staging` and `production` environments: required owner reviewer, `main` only, admin bypass off (`docs/m20/M20-staging-package.md` steps 1–2). **Before any environment secret is added.**              |
| A5  | Account security                | The collaborator turns on GitHub 2FA.                                                                                                                                                                   |

A2, A3 and A5 are owner decisions. Until A2 and A4 are in place, write access can push to an
unprotected `main` and start the manual deploy and backup workflows.

## B. Your computer

**Prerequisites:**

- Git;
- **Node 24** (the repo accepts 20.19 or later, but CI and Docker use 24);
- a GitHub account with 2FA.

**Platform notes:**

- **Windows:** Docker isn't needed. Local Firefox tests need the Microsoft VC++ runtime.
- **Linux:** `npm run db:local` should work, but it hasn't been verified on Linux. If it fails, use
  a system PostgreSQL 17 (see C).

```bash
git clone https://github.com/AMOS-GUY/HanziQuest.git
cd HanziQuest
npm install          # also runs prisma generate
npm run hooks:install  # secret check before every commit (SECURITY.md, "Secret guard")
```

## C. Your own database

```bash
npm run db:local     # terminal 1: keep it running
```

- **Where it runs:** a real PostgreSQL in `.local/postgres` on your machine, port 5433, user and
  password `hanziquest`.
- **Data:** it persists between runs and never leaves your computer.
- **Port clash:** set `LOCAL_PG_PORT`, and change the two URLs in `.env` to match.
- **Linux fallback:** a system PostgreSQL 17 with a UTF-8 cluster. Create the `hanziquest` role and
  database, and use the same URLs or your own port.

Then, in terminal 2:

```bash
npm run db:deploy    # apply migrations
npm run db:seed      # reference data and the HSK 1 starter lessons
npm run dev          # http://localhost:3000; register at /register (open locally)
```

**Rules:**

- `migrate reset` and `db push` are for your own local database only. The guards refuse hosted
  databases.
- **New migrations:**
  1. Run `npm run db:migrate` (`prisma migrate dev`).
  2. Run `npx prisma generate`.
  3. Restart `npm run dev`.

  Never edit an applied migration.

- **Never exchange database dumps** or backups between developers' machines.

## D. Your `.env`

Copy the example, then fill in only the rows below. **Never commit `.env`** (it's git-ignored).

```bash
cp .env.example .env    # PowerShell: Copy-Item .env.example .env
```

| Variable                                            | Your value                                                                                                                                                                |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`, `TEST_DATABASE_URL`                 | Keep the example `localhost:5433` values                                                                                                                                  |
| `AUTH_SECRET`                                       | **Generate your own:** `npx auth secret`, or `openssl rand -base64 32`                                                                                                    |
| `AUTH_URL`, `AUTH_TRUST_HOST`, `TRUSTED_PROXY_HOPS` | Keep the example values                                                                                                                                                   |
| `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`           | Optional: your own local-only `@example.test` address and a password you generate (at least 12 characters). This makes you `SUPER_ADMIN` **of your local database only**. |
| `ERASURE_LEDGER_KEY`                                | Only for restore drills: a throwaway key you generate yourself                                                                                                            |
| Everything else                                     | **Leave empty:** `APP_ENV`, `SENTRY_DSN`, `REGISTRATION_MODE`, `PASSWORD_RESET_LINKS`, `LEARNING_ANALYTICS` and the rest                                                  |

**Never shared between people, and never sent to a collaborator:**

- **Database URLs:** staging or production, pooled or direct.
- **App secrets:**
  - staging or production `AUTH_SECRET`;
  - `DEPLOY_HOOK_URL`;
  - the staging seed admin password.
- **Keys:**
  - `age` private keys;
  - the real `ERASURE_LEDGER_KEY`;
  - any Sentry DSN that isn't your own.
- **Accounts:** Render, Neon or GitHub tokens or dashboard logins.
- **Files:** anyone's `.env`, `.env.staging.local` or `.local/`.

Developers don't create `.env.staging.local` and don't run `npm run staging:*` or `test:staging`.
Those are the owner's.

## E. Tests and CI

**Before pushing:**

```bash
npm run lint && npm run format:check && npm run typecheck && npm test && npm run build
npm run ci:local -- --fresh      # or: everything GitHub CI runs (docs/LOCAL_CI.md)
```

**When you touch services or the database** (with `db:local` running):

```bash
npm run test:integration
```

**Browser tests:**

```bash
npx playwright install chromium   # once
npm run build && npx playwright test
```

**Test accounts (D-103):**

- **Your admin:** `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD` in your `.env`, then `npm run db:seed`.
  The seed creates the account once (SUPER_ADMIN and LEARNER) and never changes an existing
  password. No test uses it: automated tests make their own accounts.
- **Browser tests clean up after themselves.** Each run gets an id (`E2E_RUN_ID`), and every
  account it registers is `e2e-<run>-<label>-<ms>-<n>@hanziquest.test`. When the run ends, the
  teardown deletes that run's accounts and their learning data. Set `E2E_KEEP_ACCOUNTS=1` to keep
  them for debugging a failure. Passwords are random per test and never stored or printed.
- **Older leftovers:** `npm run test-accounts` counts e2e accounts older than 6 hours (dry
  run). Add `--apply` to delete them. It refuses any database that isn't local or carries a
  deployment marker, prints counts only, and never selects the seeded admin, hand-made accounts,
  pilot testers or any address that isn't the exact e2e shape.
- **Hand-made accounts** (for example a collaborator's dev-test learner) are never deleted
  automatically. Review them by hand: list accounts that aren't e2e-shaped, check their last
  activity, and ask whoever made them before deleting one through the app's account deletion.
- **Integration tests** use their own database (`TEST_DATABASE_URL`), recreated on every run.
- **Notes with passwords** for hand-made local accounts belong in `.local/` (git-ignored; the
  secret check also refuses any tracked `.local/` file), never in the repository.

**What GitHub CI runs on every PR** (`verify` and `docker`):

- the dependency audit and migration safety checks;
- lint, formatting and typecheck;
- content validation;
- unit and integration tests;
- the migration and backup drills;
- the build;
- end-to-end tests (Chromium required, Firefox advisory);
- the smoke test and a Docker start-up test.

**Extra rules:**

- **Dependencies:** pin exact versions.
- **Handwriting:** threshold changes need real-sample evidence and an `ENGINE_VERSION` bump.
- **Test samples:** automated handwriting samples use participant codes starting with `TEST`.

## F. Staging

- **Deploys:** only the owner deploys, through approved `deploy-staging.yml` runs from `main`
  (Gate 8). Developers hold no staging secrets.
- **Staging is synthetic** apart from the D-086 pilot of at most two invited testers. Never copy
  data between local, staging and production.
- **A developer's staging access is a `LEARNER` account** through a single-use invite, once D-086's
  prerequisites are met. Whether that uses one of the two pilot places is an owner decision.
- **No staging admin for developers:** a staging admin can see real testers' data (`users:read`),
  and D-056 allows only the seeded staging admin. Test admin features locally, where you're
  `SUPER_ADMIN` with synthetic data.

## G. Access boundaries

| Area                                                                                 | Developer collaborator             | Owner                |
| ------------------------------------------------------------------------------------ | ---------------------------------- | -------------------- |
| Code                                                                                 | PRs to `main`, merged after review | Merges               |
| Local app and database                                                               | Everything, on your own machine    | Same, on theirs      |
| Staging app                                                                          | `LEARNER`, by invite               | Seeded staging admin |
| Staging and production infrastructure, environments, secrets, deploys, backups, keys | None                               | Only                 |
| Production                                                                           | None                               | Not yet created      |
