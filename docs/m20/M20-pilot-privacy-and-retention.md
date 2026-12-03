# M20: pilot privacy, minimum age and retention (D-087)

This covers owner decisions O-3 (privacy notice and terms), O-4 (minimum age 16) and O-5
(retention) for the D-086 two-person staging pilot.

**Status:** implemented in a PR for review.

- **`LEGAL_VERSION` isn't bumped yet.** Bump it once the owner has reviewed the documents and
  the implementation together, and before any tester registers.
- **No deployment is authorized:** Gate 8 still applies.
- **D-088** enforces the D-086 pilot in code (tester limit, invite purposes, Learner-only
  testers, feedback deletion, staging-only retention): `M20-pilot-enforcement.md`.

## Where each decision lives

| Decision                              | Implementation                                                                                                                                                                                                                                                               | Tests                                                                                                       |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Operator and contact                  | `src/features/legal/operator.ts`, used on `/privacy`, `/terms` and `/beta-guide`                                                                                                                                                                                             | —                                                                                                           |
| Minimum age 16                        | **Rule:** `features/legal/age.ts` (`MINIMUM_AGE`). **Checkbox:** on the sign-up form. **Server check:** `registerUser` itself (D-088), for every caller. **Stored:** `Profile.ageConfirmedAt` and `ageConfirmedMinimum` (migration `profile_age_confirmation`, expand-only). | `tests/unit/validation.test.ts`, `tests/integration/registration.test.ts`, `tests/e2e/auth-journey.spec.ts` |
| Audit records, 90 days                | `APPROVED_RETENTION` and `applyApprovedRetention` in `features/operations/retention.ts`, run by `retention-job.ts`                                                                                                                                                           | `tests/integration/retention-pilot.test.ts`                                                                 |
| Feedback, 90 days                     | Same as audit records (`feedbackDays`)                                                                                                                                                                                                                                       | Same                                                                                                        |
| Expired rate-limit records            | `lib/security/rate-limit.ts` deletes expired buckets at most every 5 minutes per instance, and the daily job deletes them too. Keys are stored as HMAC-SHA-256, never as email or IP.                                                                                        | `tests/unit/rate-limit.test.ts`, `retention-pilot.test.ts`                                                  |
| Pilot accounts, 30 days after the end | `features/operations/pilot.ts`, `npm run staging:ops:pilot-close` (D-088: staging marker required, testers found by registration history)                                                                                                                                    | `d088-pilot.test.ts`, `retention-pilot.test.ts`, `tests/unit/pilot-close.test.ts`                           |
| Backups, 30 days                      | `.github/workflows/backup.yml`, `retention-days: 30` (unchanged)                                                                                                                                                                                                             | —                                                                                                           |
| Handwriting research excluded         | Notice and terms. The lab stays staff-only and is unchanged.                                                                                                                                                                                                                 | —                                                                                                           |

## The automatic job

`src/instrumentation-node.ts` starts `startRetentionJob`. It runs about a minute after start-up,
then every 24 hours.

- **Where it runs:** only when `APP_ENV` is `staging` (D-088). It never runs on production, even
  when called directly; production retention needs its own owner decision. Local development
  and tests never run it. The start-up log says `[retention] scheduled` on staging.
- **When it skips a run:** unless the database is ready for this deployment (right
  `DeploymentMarker`, migrations applied, no pending restore gate). It never prunes a restored
  or mismatched database.
- **What it deletes:** audit entries and feedback older than 90 days, expired rate-limit buckets,
  and expired or used reset links.
- **Audit trail:** it writes an `ops.prune` audit entry only when it deleted something.
- **When the service sleeps:** Render Free sleeps after 15 idle minutes, so a run can be late. It
  catches up at the next start. The notice says so.
- **By hand:**
  - `npm run ops:prune -- --approved` is a dry run of the approved schedule.
  - Add `--apply` to run it. `--approved` refuses a production database (D-088).
- **Checking it on staging** (read-only, after Gate 8): `npm run staging:db:inspect` prints
  audit records and feedback older than 90 days and expired rate-limit records. After a run they
  should be 0.

## Ending the pilot

1. **Record the end date.** The owner decides it and writes it in the pilot log (below). That
   starts the 30-day clock.
2. **Close registration.** Revoke any unused invites (Admin → Invites).
3. **Dry run** against staging, which prints the deadline:

   ```bash
   npm run staging:ops:pilot-close -- --ended YYYY-MM-DD
   ```

   It reads the direct URL from `.env.staging.local`, like the other `staging:*` scripts. It
   warns about any learner account that is neither a pilot tester nor synthetic (D-056 says
   there should be none); those are never deleted.

4. **Delete:** run it again with `--apply` before the deadline.
   - It deletes every account registered with a pilot tester invite (D-088: found by that
     registration history, whatever roles it holds), with all its learning data. Staff accounts,
     the seeded admin and synthetic `@example.test` accounts stay.
   - Each deletion writes a `pilot.account.delete` audit entry with no personal data.
   - It refuses any database not marked `staging` (production, unmarked or unknown) and a
     future end date.
   - The pilot slots stay used: the pilot can't be refilled without a new owner decision.
5. **Record** the run date and the number of accounts in the pilot log.
6. **What remains afterwards** (stated in the notice):
   - audit records and feedback, unlinked, deleted at 90 days by the job;
   - backups taken before the deletion, which expire after 30 days.
7. **Local copies:** delete any decrypted backup used in a restore drill as soon as the drill
   ends (`M20-backup-recovery-plan.md`, step 8).

The script needs the staging database URL. Only the owner holds it (Gate 8). It isn't run until
staging exists.

## Pilot log

| Item                       | Date | By  | Notes |
| -------------------------- | ---- | --- | ----- |
| Pilot start (first invite) | —    | —   | —     |
| Pilot end (recorded)       | —    | —   | —     |
| `ops:pilot-close --apply`  | —    | —   | —     |

## What's verified, and what isn't

| Statement in the notice                      | Source                                                                                       | Verified                                                                                          |
| -------------------------------------------- | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Hosting: Render, Frankfurt                   | `render.staging.yaml` (`region: frankfurt`)                                                  | Configuration only. Staging isn't provisioned yet.                                                |
| Database: Neon                               | `M20-staging-package.md` step 3                                                              | **The region is unknown** until the project is created. It's left as a placeholder in the notice. |
| Backups on GitHub, encrypted, 30 days        | `backup.yml`                                                                                 | Yes. The GitHub storage location isn't stated.                                                    |
| No outside error reporting                   | D-088: staging refuses to start with `SENTRY_DSN` set; the reporter never sends from staging | Yes, in code (`lib/env.ts`, `lib/monitoring/report.ts`)                                           |
| Browser loads nothing from other sites       | CSP `'self'` in `next.config.ts`; `next/font` is self-hosted at build time                   | Yes                                                                                               |
| Essential cookies only                       | Auth.js session and CSRF cookies                                                             | Yes                                                                                               |
| No emails sent                               | No mail code; reset links are staff-issued and off                                           | Yes                                                                                               |
| Rate-limit windows from 1 minute to 24 hours | `lib/security/rate-limit.ts`                                                                 | Yes                                                                                               |
| Database provider recovery history           | Neon Free, "6-hour history" (M11 docs, 2026-11-11)                                           | The number isn't re-verified, so the notice doesn't state it                                      |
| Hosting provider's own logs                  | Render                                                                                       | **Unknown:** their content and retention aren't documented here                                   |

## Open items for the owner

These are also in the PR report.

1. **Jurisdiction and 16–17-year-olds.** Which law applies depends on where the operator and the
   testers are. Before external registration, decide:
   - whether more safeguards or guardian consent are needed for 16- and 17-year-olds;
   - the rights and complaint wording;
   - the governing law.

   These are still `[placeholders]` in the documents. Nothing here claims legal sufficiency.

2. **The Neon region**, once the staging project exists.
3. **Processor terms** (data processing agreements) for Render, Neon and GitHub.
4. **Requests for early deletion.** Feedback: a Super Admin can delete one item or all of an
   account's (D-088, `M20-pilot-enforcement.md`). Audit records before 90 days: still no tool,
   by design (integrity); it would be a manual database operation by the owner.
5. **Account ids in audit records.** They keep the account id, IP and user agent for 90 days after
   deletion, as disclosed. Removing them sooner would need a new decision.
6. **`SENTRY_DSN`:** staging now refuses to start with it (D-088).
7. **Production.** The job runs on staging only (D-088). Production retention needs its own
   decision before launch.
8. **Bump `LEGAL_VERSION`** after review, before the first invite.
