# M20: the D-086 pilot enforced in code (D-088)

D-086 allows a private staging pilot with at most two external testers. D-087 set the privacy
notice, the minimum age and retention. D-088 makes the pilot's rules technical controls instead
of procedures. The owner's decisions:

- **D1:** at most two successful tester registrations over the whole pilot. Deleting an account
  doesn't free its slot, and replacing a tester needs separate owner approval. Unused invites
  that expire or are revoked release their reservation. Synthetic accounts never count.
- **D2:** Super Admin can delete feedback (there is no `ADMIN` role; see below). SUPPORT and
  MODERATOR keep triage only. Audit records never contain the message.
- **D3:** the automatic D-087 retention runs on staging only, never on production.

**Status:** implemented in a PR for review. Nothing is deployed and Gate 8 still applies. The
legal review items of D-087 are unchanged and still open (`M20-pilot-privacy-and-retention.md`).

## Where each control lives

| Control                                    | Implementation                                                                                                                                            | Tests                                                                                     |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Invite purposes                            | `BetaInvite.purpose` (`GENERAL`, `SYNTHETIC`, `PILOT_TESTER`), `features/invites/invites.ts` (`inviteInput`, `purposeAllowed`)                            | `tests/unit/d088-pilot-enforcement.test.ts`, `tests/integration/d088-pilot.test.ts`       |
| Synthetic accounts on `@example.test` only | `registerUser`: a `SYNTHETIC` invite needs an `@example.test` email (D-056)                                                                               | `d088-pilot.test.ts`, `tests/staging/acceptance.spec.ts`                                  |
| Lifetime limit of two testers              | `features/invites/pilot-capacity.ts`: the `PilotTesterRegistration` ledger, reservations, one advisory lock; checked in `createInvite` and `registerUser` | `d088-pilot.test.ts` (including concurrent creation and redemption)                       |
| Testers stay `LEARNER` only                | `setUserRole` (`features/administration/services.ts`) and `prisma/seed.ts` refuse staff roles for a pilot tester                                          | `d088-pilot.test.ts`                                                                      |
| Age 16+ and terms, for every registration  | `registerUser` validates with `registerFormSchema`; staging always needs an invite                                                                        | `tests/integration/registration.test.ts`, `tests/e2e/auth-journey.spec.ts`, staging suite |
| Feedback deletion                          | `deleteFeedback` (`features/feedback/feedback.ts`), permission `feedback:delete`, actions in `features/feedback/actions.ts`                               | `d088-pilot.test.ts`, `d088-pilot-enforcement.test.ts`                                    |
| Pilot close by registration history        | `features/operations/pilot.ts` (`PILOT_ACCOUNT_WHERE`), staging marker required; `npm run staging:ops:pilot-close`                                        | `d088-pilot.test.ts`, `tests/unit/pilot-close.test.ts`                                    |
| Retention on staging only                  | `features/operations/retention-job.ts` (`retentionJobEnabled`, `runRetentionOnce`); `ops:prune --approved` refuses production                             | `d088-pilot.test.ts`, `d088-pilot-enforcement.test.ts`                                    |
| No `SENTRY_DSN` on staging                 | `lib/env.ts` (fatal at start-up, value never printed), `lib/monitoring/report.ts` (never sends from staging)                                              | `tests/unit/operations.test.ts`, `d088-pilot-enforcement.test.ts`                         |
| Retention counts                           | `scripts/db-inspect.ts` (read-only transaction)                                                                                                           | Local rehearsal                                                                           |

## How the tester limit works

- **Registered testers** are rows in `PilotTesterRegistration`: one per redeemed pilot invite,
  written in the registration transaction. The ledger has no link to the account and holds no
  personal data, so deleting an account (by the tester, by staff or by pilot close) leaves the
  slot used. It is append-only: nothing in the app deletes from it.
- **Reserved slots** are pilot invites that can still be used: not revoked, not expired, not
  used.
- **Creating a pilot invite** takes the lock, then needs `registered + reserved < 2`.
- **Redeeming one** takes the same lock inside the registration transaction, then needs
  `registered < 2`. This catches invites created outside the service, for example by editing
  the database by mistake.
- **The lock** is `pg_advisory_xact_lock(hashtext('hanziquest:pilot-tester-capacity'))`. It is
  held until the transaction commits or rolls back, so concurrent requests are serialised.
  The integration tests fail when the lock is removed (checked by removing it on purpose).
- **A failed registration** (email already used, age or terms missing, pilot full) rolls back
  the whole transaction: the invite isn't used and no slot is taken.

## Inviting a pilot tester

Only once every D-086 prerequisite is met and Gate 8 has been authorized
(`M20-tester-access-plan.md`).

1. Sign in as the staging Super Admin → **Admin → Invites**.
2. Check **Pilot testers**: registered, invited and free slots.
3. Create an invite with purpose **Pilot tester**, uses **1**, valid for **1 to 7** days. The
   label says who or what it is for without personal data (for example "Pilot tester A").
4. Copy the code (shown once) and send the URL and the code by different channels.
5. After the tester registers, check **Admin → Users**: "Pilot tester (Learner only)" and only
   the Learner role.

**Mistakes:** revoke an unused pilot invite to release its slot. A used slot is never
released. Replacing a tester needs the owner's separate approval, and then a new decision on
how to record it: the code has no way to add a slot.

**Synthetic invites** (acceptance runs): purpose **Synthetic test accounts**, any number of
uses, short expiry. Registration then only accepts `@example.test` addresses.

## Deleting feedback early

For a request to delete someone's feedback, or a message that contains personal data we
shouldn't keep. Super Admin only.

- **One item:** Admin → Feedback → the item → **Delete** → reason → **Delete feedback**.
- **Everything an account sent:** Admin → Users → the account → **Delete this account's
  feedback** → reason → **Delete feedback**.
- **Reasons** are a fixed list: "The person asked for it to be deleted" (`DATA_SUBJECT_REQUEST`)
  or "It contains personal data we shouldn't keep" (`CONTAINS_PERSONAL_DATA`). No free text.
- **The audit log** gets one `feedback.delete` entry per item: its kind, status, date, the
  reason and whether it was one item or the whole account. Never the message, page, browser or
  staff note.
- **Feedback from a deleted account** is unlinked, so it can only be found on the Feedback page
  (by date or content), and deleted from there.
- **Audit records** can't be deleted early. They expire at 90 days (D-087).

## Who can do what with feedback

| Role              | See feedback | Change status (triage) | Delete |
| ----------------- | ------------ | ---------------------- | ------ |
| SUPER_ADMIN       | yes          | yes                    | yes    |
| CURRICULUM_EDITOR | yes          | yes                    | no     |
| MODERATOR         | yes          | yes                    | no     |
| SUPPORT           | yes          | yes                    | no     |
| ANALYST           | no           | no                     | no     |
| CONTENT_REVIEWER  | no           | no                     | no     |
| LEARNER           | no           | no                     | no     |

The owner's decision named "SUPER_ADMIN and ADMIN". This codebase has no `ADMIN` role. On
2026-12-04 the owner confirmed: Super Admin is the only deletion authority, every other role is
denied, and no new role is invented.

## Local staging rehearsal (2026-12-04)

A production build run with `APP_ENV=staging` against an isolated local database marked
`staging` (`hanziquest_rehearsal_staging` on the local cluster), with a second local database
marked `production` for the refusal checks. No hosted database or service was contacted. The
rehearsal script and its secrets stay in the git-ignored `.local/rehearsal/`.

| #   | Check                                              | Result                                                                                                                               |
| --- | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Start-up and readiness                             | Pass: `/api/health` 200, `environment: staging`, `databaseEnvironment: ok`; log `[retention] scheduled`                              |
| 2   | Synthetic registration with `@example.test`        | Pass; an `@example.org` address with the synthetic invite is refused; no age confirmation is refused                                 |
| 3   | Synthetic accounts don't use pilot slots           | Pass: ledger 0 after synthetic registrations                                                                                         |
| 4   | First and second tester registrations              | Pass                                                                                                                                 |
| 5   | Third tester refused                               | Pass: "The private pilot is full"; creating a pilot invite then says "2 registered"                                                  |
| 6   | Concurrent registrations                           | Pass: 4 at once through the browser with extra invites inserted directly: exactly 2 succeeded                                        |
| 7   | Deleting a tester doesn't free the slot            | Pass: ledger still 2, new pilot invite refused                                                                                       |
| 8   | Expired and revoked unused invites release slots   | Pass: third invite refused, allowed after one expired; revoking two (through the admin page) freed both                              |
| 9   | Testers can't get staff roles                      | Pass: the checkbox is disabled; forcing it in the browser is refused by the server; roles stay `LEARNER`                             |
| 10  | Feedback deletion by role                          | Pass: the matrix above; replaying the Super Admin's delete request with SUPPORT, MODERATOR and CURRICULUM_EDITOR sessions is refused |
| 11  | Audit entries hold no message                      | Pass: 3 `feedback.delete` entries with kind, status, date, reason and scope only                                                     |
| 12  | Retention deletes eligible audit and feedback rows | Pass: the first run (~60 s after start) deleted the 91-day rows and kept the 89-day ones                                             |
| 13  | Expired rate-limit records cleaned up; keys hashed | Pass: removed by the limiter's cleanup; every key is `name:<64-hex HMAC>`, no email or IP                                            |
| 14  | Pilot close dry run, then `--apply`                | Pass: dry run listed 1 tester; `--apply` deleted it, kept the seeded admin and 9 synthetic accounts                                  |
| 15  | Pilot close refuses unmarked and production        | Pass: production-marked, unmarked (local dev database) and a future end date all refused, exit code 1                                |
| 16  | No start with `SENTRY_DSN`                         | Pass: exit code 1, the log names `SENTRY_DSN`, the value appears 0 times                                                             |

**Found and fixed during the rehearsal:** after deleting all of an account's feedback, the
confirmation disappeared with the card. The card now stays on the page for Super Admins.

**A trap for anyone writing rehearsal SQL:** the local cluster's time zone isn't UTC, and the
app's timestamp columns are UTC without a time zone. Use `now() at time zone 'UTC'` in raw SQL.

## Open items

- **Forgotten passwords:** a new account would need a new slot. Staff reset links (O-6) are
  off. Decide before the pilot how a locked-out tester is handled.
- **Replacing a tester:** needs the owner's approval and a decision on how to record it.
- **`GENERAL` invites on production:** unchanged D-041 behaviour. A production beta needs its
  own decisions anyway.
- **Legal review (D-087):** jurisdiction, 16-17-year-olds, governing law, processor terms, Neon
  region, `LEGAL_VERSION` bump. Not changed here.
