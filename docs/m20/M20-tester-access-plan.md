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

O-3, O-4 and O-5 were decided on 2026-12-03 (D-087) and implemented for review. See
`M20-pilot-privacy-and-retention.md`. Still open:

- **Jurisdiction:** safeguards for 16–17-year-olds, rights and complaints, governing law.
- **Neon region:** fill it in once the database exists.
- **Processor terms** (data processing agreements) with the providers.
- **The `LEGAL_VERSION` bump,** after review.
- **Staging itself:** O-1 (provisioning and protections) and O-2 (Gate 8).

D-088 enforces the pilot's own rules in code: at most two tester registrations over the whole
pilot, single-use 1-7 day pilot invites, Learner-only testers, synthetic accounts on
`@example.test` only. See `M20-pilot-enforcement.md`.

## How staging is provisioned

The source is `M20-staging-package.md` and `render.staging.yaml`. It's unchanged here.

| Part     | Setup                                                                                                                                                                                                   |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| App      | Render Free web service `hanziquest-staging`, Frankfurt, Docker. Auto-deploy off; deploys only through `deploy-staging.yml`. Default URL `https://hanziquest-staging.onrender.com`.                     |
| Database | Separate Neon Free project `hanziquest-staging`: pooled URL for the app, direct URL for migrations. `DeploymentMarker` = `staging`, else readiness is 503.                                              |
| Guards   | `APP_ENV=staging` refuses open registration and `SENTRY_DSN` at start-up and shows a "Staging" banner. Staff reset links are on, staging only (D-089). Only synthetic and pilot tester invites (D-088). |

## Creating the tester's account

- **The local development account can't be moved.** Copying databases into staging is forbidden, and
  staging refuses a database that isn't marked `staging`. The account is recreated instead.
- **Use the normal flow. No special process is needed:**
  1. The owner signs in as the seeded staging Super Admin → **Admin → Invites**.
  2. Choose the purpose **Pilot tester**, uses **1**, valid for **1 to 7** days. The server refuses
     anything else, and refuses a third tester (registered testers plus open pilot invites can
     never exceed two). Only the code's hash is stored. The code is shown once, and creation is
     audit-logged (`features/invites/invites.ts`, D-088).
  3. The tester opens the staging URL and registers with the code. They confirm they are at least
     16 and accept the beta terms, choose their own password (at least 10 characters) and
     onboard. The registration takes one of the two lifetime pilot slots.
  4. New accounts are `LEARNER` by default. Grant nothing: the server refuses any staff role for
     a pilot tester (D-088).
- **The email is only a login identifier.** The app sends no email, and a pseudonymous address
  minimises personal data.
- **Check:** in Admin → Users the account has only `LEARNER` and shows "Pilot tester", and the
  tester can sign in. Admin → Invites shows the pilot slots used.
- **Mistakes:** revoke an unused pilot invite (Admin → Invites) to release its slot. A used slot
  is never released, even if the account is deleted: replacing a tester needs the owner's
  separate approval (D-088).

## Delivering credentials

- **Send only the invite code, never a password.** The tester chooses the password, so nobody else
  knows it.
- **Send the URL and the code by different channels.** The code is single-use and expires, and it can
  be revoked in Admin → Invites.
- **A forgotten password** can't be fixed with a new invite and account any more: a new account
  needs a new pilot slot, and the two lifetime slots can't be refilled without the owner's
  approval (D-088). Instead, the owner sends a staff-issued reset link, which staging has on for
  the pilot (D-089). See `M20-pilot-tester-onboarding.md`.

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
