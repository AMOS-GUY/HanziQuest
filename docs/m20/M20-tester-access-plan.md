# M20: giving an external tester access through staging

**Status: plan only.** Nothing was deployed, provisioned, configured or written to any database.
This doesn't name the tester: personal details stay out of the repository.

## Owner decision O-15 (D-086): approved with conditions, 2026-12-03

D-056 keeps staging synthetic. D-086 makes one narrow exception: a pilot of **at most two**
explicitly authorized external testers. Its conditions:

- **Access:** single-use invites that expire in 1–7 days. `LEARNER` only.
- **Before registration:** a minimum privacy notice and testing terms.
- **Age:** an explicit minimum age.
- **Retention:** a documented and implemented retention and deletion policy.
- **Data:** only what testing needs. No payments, and no unnecessary sensitive data.
- **Review:** the pilot is reviewed before any expansion.

**Not covered:** public registration, a general beta, production, and deployment. Gate 8 still
needs separate explicit authorization.

### Prerequisites still open (testers stay blocked)

| Condition                      | Today                                                                                             | Needed                                                                                                                        |
| ------------------------------ | ------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Privacy notice and terms (O-3) | Draft pages, `LEGAL_VERSION = "2026-11-beta-draft-1"`. Registration requires accepting the terms. | Owner-approved minimum text, then bump `LEGAL_VERSION`                                                                        |
| Minimum age (O-4)              | The privacy page has a placeholder. Registration has no age question.                             | The owner sets the age. Show it in the notice and terms, and possibly add an age confirmation at registration.                |
| Retention and deletion (O-5)   | `ops:prune` exists, but no periods are chosen or scheduled.                                       | The owner chooses periods. Document them in `DEPLOYMENT.md`, schedule or run pruning, and set the account-deletion procedure. |
| Staging (O-1, O-2)             | Not protected or provisioned                                                                      | Package steps 1–6, then Gate 8                                                                                                |

## How staging is provisioned

The source is `M20-staging-package.md` and `render.staging.yaml`. It's unchanged here.

| Part     | Setup                                                                                                                                                                               |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| App      | Render Free web service `hanziquest-staging`, Frankfurt, Docker. Auto-deploy off; deploys only through `deploy-staging.yml`. Default URL `https://hanziquest-staging.onrender.com`. |
| Database | Separate Neon Free project `hanziquest-staging`: pooled URL for the app, direct URL for migrations. `DeploymentMarker` = `staging`, else readiness is 503.                          |
| Guards   | `APP_ENV=staging` refuses open registration at start-up and shows a "Staging" banner. Reset links are off (D-047).                                                                  |

## Creating the tester's account

- **The local development account can't be moved.** Copying databases into staging is forbidden, and
  staging refuses a database that isn't marked `staging`. The account is recreated instead.
- **Use the normal flow. No special process is needed:**
  1. The owner signs in as the seeded staging Super Admin → **Admin → Invites**.
  2. Create a **single-use** invite that expires in **1–7 days**. Only its hash is stored. The code is
     shown once, and creation is audit-logged (`features/invites/invites.ts`).
  3. The tester opens the staging URL and registers with the code. They choose their own password
     (at least 10 characters) and onboard.
  4. New accounts are `LEARNER` by default. Grant nothing.
- **The email is only a login identifier.** The app sends no email, and a pseudonymous address
  minimises personal data.
- **Check:** in Admin → Users the account has only `LEARNER`, and the tester can sign in.

## Delivering credentials

- **Send only the invite code, never a password.** The tester chooses the password, so nobody else
  knows it.
- **Send the URL and the code by different channels.** The code is single-use and expires, and it can
  be revoked in Admin → Invites.
- **A forgotten password** means a new invite and account, unless the owner approves staff-issued
  reset links (O-6).

## Access from separate computers

- **One public HTTPS URL:** no VPN and no local setup.
- **Each person signs in separately:** the owner as the staging admin, the tester as a learner.
  JWT sessions are per browser and last up to 30 days.
- **Free tier:** the service sleeps after 15 idle minutes, and the first request takes about a
  minute. Neon's monthly compute allowance suspends the database rather than billing.

## Configuration and security

- **CORS:** not needed. The app is same-origin, and no other site calls it. Cross-site mutations are
  refused unless their `Origin` matches the request host or `AUTH_URL` (`lib/api/respond.ts`).
- **`AUTH_URL`:** must be the exact public https origin, or start-up fails (`lib/env.ts`).
  `AUTH_TRUST_HOST=true` and `TRUSTED_PROXY_HOPS=1` are already in `render.staging.yaml`, so rate
  limits see the client IP.
- **Custom domain (optional):**
  - Set `AUTH_URL` on Render.
  - Update the `APP_URL` environment secret.
  - Redeploy.
  - The default `onrender.com` URL avoids all of this.
- **Secrets:**
  - A fresh staging `AUTH_SECRET`.
  - `SENTRY_DSN` unset, or a staging-only project.
  - No repository-level secrets.

## Order and authorization points

1. **Owner:** protect `staging` and create a protected `production` (package steps 1–2).
2. **Owner:** O-15 is approved with conditions (D-086). Settle the open prerequisites above:
   O-3, O-4 and O-5.
3. **Owner:** provision Neon, the `age` key and Render. Add the staging environment secrets (steps 3–6).
4. **⛔ Gate 8:** the owner explicitly authorizes the first staging deploy. Nothing below happens
   without it.
5. **Deploy and check:**
   - Deploy.
   - Seed the staging admin (`SEED_TARGET=staging`, matching marker).
   - Run `npm run test:staging`.
   - Run `backup.yml`.
6. **Owner, once every D-086 prerequisite is met:** create the tester's invite and send it as above.
7. **Tester:** registers. Confirm the account has only `LEARNER` and signs in.
