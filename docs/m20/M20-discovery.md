# Post-integration stabilization and M20 discovery

Recorded on 2026-11-30. This is an audit and plan only: **nothing was built, merged, deployed
or migrated.**

## A. Integration baseline

| Item                            | State (verified)                                                                                                                                                    |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `main`                          | `7103c01` ("Merge pull request #61"). The local checkout matched it and was clean.                                                                                  |
| Integrated PRs                  | #62 (13:02 UTC on 11-29), #63 (14:00), #48 (15:03), #58 (15:04), #61 (15:04): all MERGED                                                                            |
| GitHub CI on `7103c01`          | **success**: `verify` and `docker`. The runs on `4120ee9` and `0296937` were _cancelled_, superseded by the next merge. That's normal; they aren't failures.        |
| Firefox (advisory) on `7103c01` | **3 failed**, 31 passed, 6 skipped. **Down from 4:** the disputes test is fixed by M19. Details in risk R-03.                                                       |
| Deployments                     | **None ever.** `deploy.yml`, `deploy-staging.yml` and `backup.yml` have 0 runs.                                                                                     |
| Migrations                      | 18 shipped, the newest `20261127200200_m18_progression_integrity`. The migration drill passes, including its M18 backfill step.                                     |
| Local `ci:local` on `7103c01`   | **25 PASS, 4 BLOCKED, 2 NOT RUN, exit 0**                                                                                                                           |
| Tests                           | Unit **350** in 31 files. Integration **238** in 25 files. Chromium e2e **51 passed, 0 flaky, 29 skipped** (the skips are run-once and phone-only tests by design). |
| Locally BLOCKED / NOT RUN       | BLOCKED: Docker (3 steps) and `age` encryption. NOT RUN: Firefox and the report upload. GitHub CI runs Docker; `age` runs in `backup.yml`, which has never run.     |
| Open PRs                        | 16 (section D)                                                                                                                                                      |

## B. System health matrix

Evidence comes from this audit and from M16 to M19 and the integration passes, as noted.

| Area                             | Status                    | Evidence                                                                                     | Risk / note                                                                                                                     |
| -------------------------------- | ------------------------- | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Authentication and accounts      | VERIFIED WITH LIMITATIONS | e2e: `auth-journey`, `session-security`, `password-reset`                                    | Reset links are off in production until approved (D-047). No email recovery.                                                    |
| Invite-only registration         | VERIFIED                  | `invites.spec`; I-1 fixed (#61)                                                              | —                                                                                                                               |
| Onboarding and placement         | VERIFIED                  | `first-run`, `placement.test`; M19 keyboard and focus fixes; F-04 placement race fixed (M17) | —                                                                                                                               |
| Curriculum (HSK 1 Starter)       | VERIFIED WITH LIMITATIONS | `content:validate` passes (6 units, 16 lessons, 81 words, 102 characters)                    | **All PROVISIONAL**; 0 examples, 0 audio; the provenance list document isn't recorded; the 183 items await source approval.     |
| Learning path and progression    | VERIFIED                  | `learning.test`, `progression-integrity` (37), e2e `learning-journey`                        | —                                                                                                                               |
| Handwriting evaluation           | VERIFIED WITH LIMITATIONS | Engine unit tests and synthetic diagnostics                                                  | **No real-writer validation study** (M13 awaits owner decisions). Accuracy is unproven on real learners.                        |
| Exercise validation and attempts | VERIFIED                  | Server regrading; D-085 session, preview and time checks (37 tests)                          | Residual R-01 and R-02                                                                                                          |
| XP and mastery                   | VERIFIED                  | `progress.test`, the replay model                                                            | —                                                                                                                               |
| Streaks and daily goals          | VERIFIED WITH LIMITATIONS | `progress.test`                                                                              | Time-zone changes shift "today" (R-04)                                                                                          |
| Review scheduling                | VERIFIED                  | Replay, `getDueReviews`, review-session tests                                                | —                                                                                                                               |
| Vocabulary Explorer              | NOT ON `main`             | Open #54 (CI green on an old base)                                                           | Needs a rebase and CI on the current `main`                                                                                     |
| Statistics and analytics         | VERIFIED WITH LIMITATIONS | M15 aggregate and suppression tests; previews excluded (M18 review)                          | `/admin/learning` off until the owner approves privacy wording. "Active learners" includes previews (raw activity, documented). |
| Offline and sync                 | VERIFIED WITH LIMITATIONS | Chromium `offline-progress`, `offline-accounts`; sync tests; D-085 time bounds               | **Firefox offline e2e fails** (R-03). In-window clock trust (R-01).                                                             |
| Preview practice                 | VERIFIED                  | D-085 tests; truthful notice (#58)                                                           | —                                                                                                                               |
| Admin and content management     | VERIFIED                  | e2e `admin-*`, `content-review` and `curriculum-admin` tests                                 | —                                                                                                                               |
| PWA                              | VERIFIED WITH LIMITATIONS | Manifest e2e; the service worker in production builds                                        | Not tested on physical devices or iOS Safari.                                                                                   |
| Mobile responsiveness            | VERIFIED WITH LIMITATIONS | M19 audit, 360 to 430 px and tablet; mobile e2e project (Pixel 7)                            | Emulation only, no physical devices. Practice pages lack an `<h1>` until #49 merges.                                            |
| Accessibility                    | VERIFIED WITH LIMITATIONS | axe WCAG 2.1 A and AA in light and dark (Chromium); M19 keyboard fixes                       | **No real screen-reader pass.** Firefox's axe test crashes (R-03).                                                              |
| Security and privacy             | VERIFIED WITH LIMITATIONS | Headers e2e; CSP lint; audit step passes; D-085 adversarial tests                            | Legal pages are drafts awaiting review (roadmap's beta blockers).                                                               |
| Database integrity               | VERIFIED WITH LIMITATIONS | Migration and backup drills pass locally                                                     | The **encrypted** backup round trip (`age`) has never run anywhere: `backup.yml` has 0 runs.                                    |
| Error handling                   | VERIFIED WITH LIMITATIONS | `handleApi` mapping, error view; the local-CI false pass fixed (#62)                         | —                                                                                                                               |
| CI reliability                   | VERIFIED WITH LIMITATIONS | `main` green; dispute flake fixed; the I-1 flake fixed                                       | Firefox is advisory and red (R-03). Local CI can't run Docker or `age`.                                                         |
| Deployment readiness             | **NOT TESTED**            | Deploy workflows never run; staging never provisioned                                        | **This is the main gap between the product and real learners.**                                                                 |
| Documentation                    | VERIFIED WITH LIMITATIONS | PROGRESS, DECISIONS (D-085, D-084), the `m16` to `m19` folders, integration docs             | The ROADMAP's milestone numbering differs from the mission numbering (M17 and M18 were used for integrity work).                |

## C. Risk register

| ID   | Risk                                                                                                                 | Severity       | Likelihood            | Impact                                                                                          | Mitigation                                                                                 | Act now?                                             |
| ---- | -------------------------------------------------------------------------------------------------------------------- | -------------- | --------------------- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | ---------------------------------------------------- |
| R-00 | **The product has never been deployed**, even to staging. The deploy workflow is untested end to end.                | High (product) | Certain               | No learner can use HanziQuest. The first deploy carries the risk of everything untried at once. | M20 (below)                                                                                | **Yes**, as the next milestone, with owner approvals |
| R-01 | The device clock is trusted inside a real offline window, so a learner can choose spaced timestamps after a download | Medium         | Low (needs scripting) | Self-only inflated mastery and streak                                                           | Documented. A trusted clock or signed offline tickets would be its own milestone.          | No                                                   |
| R-02 | Guided mistakes and hint counts are reported by the browser                                                          | Low            | Low                   | At most 5 XP per guided attempt; under-reported hints                                           | Inherent; server-delivered hints would be the fix                                          | No                                                   |
| R-03 | **Firefox e2e fails:** `accessibility` (Page crashed, light and dark) and `offline-progress`                         | Medium         | Certain on Firefox    | Unknown Firefox support; possible real crash or offline bug for Firefox learners                | Investigate: reproduce locally (needs the VC++ runtime) or from CI traces. Advisory today. | Yes, inside M20 (device and browser pass)            |
| R-04 | A time-zone change re-buckets "today"                                                                                | Low            | Low                   | About one extra day of caps or goal                                                             | Policy question (how often a time zone may change)                                         | No                                                   |
| R-05 | Historical progress from before D-085 isn't rewritten                                                                | Low            | Certain (past data)   | Old locked-preview or backdated progress stays                                                  | Deliberate: no irreversible rewrite                                                        | No                                                   |
| R-06 | No real screen-reader validation                                                                                     | Medium         | —                     | Unknown blockers for screen-reader users                                                        | A manual NVDA or VoiceOver pass                                                            | Yes, inside M20                                      |
| R-07 | The encrypted backup round trip (`age`) has never run                                                                | Medium         | —                     | A restore could fail when needed                                                                | Run `backup.yml` against staging                                                           | Yes, inside M20                                      |
| R-08 | Stale learner-facing PRs (#49, #51, #52, #54), with CI from a pre-M18 base                                           | Medium         | Certain               | Merging without fresh CI could regress                                                          | Update each branch and get fresh CI before merging                                         | Yes, as an owner decision                            |
| R-09 | Dependabot TypeScript 7 (#11) fails lint: "typescript-eslint does not support TS 7.0"                                | Low            | Certain               | Can't merge yet                                                                                 | Defer until typescript-eslint supports TS 7                                                | No: defer                                            |
| R-10 | Dependabot react-hook-form 7.92 (#38) fails the production dependency audit                                          | Medium         | Certain               | A high or critical advisory in the bumped tree                                                  | Don't merge. Recheck when the next version lands, or close.                                | No: keep it blocked                                  |
| R-11 | Handwriting accuracy is unproven on real writers                                                                     | Medium         | —                     | Learners may get wrong grades. Disputes exist, but no study.                                    | M13 validation study (owner decisions, recruiting)                                         | No: owner-driven                                     |
| R-12 | The content is all PROVISIONAL, with no teacher review yet                                                           | Medium         | Certain               | Learners see "provisional" content                                                              | The review workflow exists; needs a qualified reviewer                                     | No: owner-driven                                     |

No new defect was found in the integrated code. Every test suite that ran on `7103c01` passed.

## D. PR backlog review

**No PR was changed.** "Stale CI" means the green result comes from a base before M18 and M19,
22 commits behind. `git merge-tree` against `main` is clean for every PR.

| PR         | What                                                         | Relevant?                         | Base OK?                                                        | Risk                                                                        | Protected policy?                               | Recommendation                                                              |
| ---------- | ------------------------------------------------------------ | --------------------------------- | --------------------------------------------------------------- | --------------------------------------------------------------------------- | ----------------------------------------------- | --------------------------------------------------------------------------- |
| #46        | M13 docs: stale sample-size wording                          | Yes                               | main                                                            | none                                                                        | no                                              | **Update the branch → merge** (docs)                                        |
| #47        | Label toolkit results exploratory                            | Yes                               | **No: targets `feature/m13-analysis-toolkit`** (merged via #34) | low                                                                         | no                                              | **Retarget to `main`**, fresh CI, then merge                                |
| #49        | `<h1>` on practice and word pages                            | Yes (M19 N-01)                    | main                                                            | low. Touches `practice-runner.tsx`, which #58 also changed; merges cleanly. | no                                              | **Update, then merge first** among the learner PRs                          |
| #50        | Branch-protection proposal (inactive) and contributor docs   | Yes                               | main                                                            | none until activated                                                        | governance (owner)                              | **Owner review.** Activation is a separate decision.                        |
| #51        | Practice tab and practice hub in the learner layout          | Yes                               | main                                                            | medium (navigation)                                                         | no                                              | **Update → review → merge**                                                 |
| #52        | Home: what you've learned, next achievement                  | Yes                               | main                                                            | low. Read-only queries, previews unaffected.                                | no (it reads achievements, doesn't decide them) | **Update → merge after #51**                                                |
| #53        | Product evolution docs                                       | Partly: written before M16 to M19 | main                                                            | none                                                                        | no                                              | **Refresh or close.** Owner choice: its recommendations predate M16 to M19. |
| #54        | M16.1 Vocabulary Explorer and audio doc                      | Yes                               | main                                                            | medium (new page). Eligibility uses lesson states, consistent with D-085.   | no                                              | **Update → fresh CI → merge.** The audio is research only.                  |
| #36        | Production patch bumps (2 packages)                          | Yes                               | main                                                            | low                                                                         | no                                              | **Update/rebase → merge** if green                                          |
| #37        | Dev-dependency group (4)                                     | Yes                               | main                                                            | low                                                                         | no                                              | **Rebase → merge** if green                                                 |
| #38        | react-hook-form 7.92                                         | —                                 | main                                                            | **audit fails** (high or critical)                                          | no                                              | **Don't merge**; wait for a fixed version or close                          |
| #10        | `@types/node` 26                                             | Questionable: CI runs Node 24     | main                                                            | type-only, but a mismatched major                                           | no                                              | **Defer or close.** Match `@types/node` to the runtime major (24).          |
| #11        | TypeScript 7.0.2                                             | Not yet                           | main                                                            | **lint fails** (typescript-eslint has no TS 7 support)                      | no                                              | **Defer** until typescript-eslint supports TS 7                             |
| #7, #8, #9 | GitHub Actions checkout, setup-node, upload-artifact v4 → v7 | Yes                               | main                                                            | medium: 136 commits behind; changes the CI runtime                          | no                                              | **Rebase → fresh CI → merge one at a time**                                 |

**Suggested order** (owner):

1. #46 and #47 (docs and a label).
2. #49, then #51, #52 and #54, each updated first.
3. #36 and #37.
4. #7, #8 and #9, one at a time.
5. Hold #38, #10 and #11.
6. Decide #50 and #53.

## E. M20 proposal

### Candidates

|               | 1 · Beta launch readiness (recommended)                                                                                                                                                                                                                                                           | 2 · Words & Sound (finish M16)                                                                | 3 · Content credibility (review and depth)                                                     |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Problem       | Nobody can use HanziQuest. It has never been deployed, and the roadmap's pre-launch blockers are still open.                                                                                                                                                                                      | No pronunciation audio and no vocabulary page on `main`                                       | All content is PROVISIONAL, with no examples. Single level.                                    |
| Learner value | **Highest.** It takes the product from 0 learners to the first 5–10.                                                                                                                                                                                                                              | High for listening and recall                                                                 | High for trust and learning quality                                                            |
| Scope         | Staging provisioning and the first deploy (owner approvals); `test:staging` over https; `backup.yml` with `age` against staging; Firefox crash and offline investigation and fixes; physical device and stylus pass; manual screen-reader pass; land the updated learner PRs (#49, #51, #52, #54) | Merge #54; audio pipeline per `M16-audio-foundation.md` (source, storage, CSP, offline cache) | Teacher review via `curriculum:review`; example-sentence field and content; HSK 1 completeness |
| Dependencies  | **Owner:** legal review, hosting approval, secrets, the reset-procedure decision. GitHub Actions available.                                                                                                                                                                                       | Owner: audio source and licence, possibly a cost                                              | A qualified reviewer (human), source approvals                                                 |
| Risks         | First deploy surprises; free-tier limits; the legal review timeline                                                                                                                                                                                                                               | Licensing, cost, offline storage                                                              | Can't be done by engineering alone                                                             |
| Complexity    | Medium. Engineering 3–6 days spread out, with the owner's time dominating.                                                                                                                                                                                                                        | Medium to high                                                                                | Low engineering, high human effort                                                             |
| Exclusions    | New features, new exercise types, policy changes                                                                                                                                                                                                                                                  | —                                                                                             | —                                                                                              |

### Recommended: M20 — Beta launch readiness

**Mission.** Take the integrated `main` to a verified staging deployment that the first invited
learners could use, with the browser, device and accessibility gaps closed or documented. Every
step that needs owner approval stops at that approval.

**Objectives and work packages.**

1. **WP1 · Backlog landing.** Update, get fresh CI for, and review #49, #51, #52 and #54, in that
   order. Retarget #47, and merge #46 and #47 (owner merges).
2. **WP2 · Firefox.** Reproduce the "Page crashed" in `accessibility.spec` and the
   `offline-progress` failure, from CI traces or locally. Fix real defects. If it's a harness
   issue, document it.
3. **WP3 · Staging (owner-gated).**
   - Provisioning steps 1–7 (`M11_STAGING_ARCHITECTURE.md`): the GitHub `staging` environment
     and secrets, hosting and database (free tier, D-056), and `APP_ENV` plus `DeploymentMarker`.
   - The first `deploy-staging.yml`.
   - `test:staging` over https, 12/12.
4. **WP4 · Backups.** Run `backup.yml` against staging, verifying the `age` encryption and a
   restore drill.
5. **WP5 · Devices and accessibility.**
   - **Devices:** a physical Android phone and an iPhone or iPad, and a stylus, to cover the
     canvas, PWA install and offline.
   - **Screen reader:** a manual NVDA or VoiceOver pass over onboarding, placement, a lesson,
     review and a preview.
   - **Output:** findings, with fixes for P1 and P2 issues.
6. **WP6 · Launch checklist.** Record the owner decisions still needed:
   - the legal pages and `LEGAL_VERSION`;
   - the age policy;
   - retention;
   - the reset procedure (D-047);
   - invite codes for the first learners.

**Acceptance criteria.**

- **CI:** `main` green on GitHub, with Firefox green or each remaining failure explained and
  ticketed.
- **Staging:** it serves `main` with readiness `staging`; `test:staging` passes 12/12 over https;
  and `backup.yml` passes with encryption and restore.
- **Devices and screen reader:** both passes logged, with P1 and P2 issues fixed or ticketed.
- **Backlog:** #49, #51, #52 and #54 merged or explicitly deferred.
- **Unchanged:** invite-only registration and every protected policy.

**Testing plan.**

- Fresh `ci:local` and GitHub CI per PR, as in the integration passes.
- `test:staging` against the deployment.
- The backup workflow.
- Manual device and screen-reader scripts, with results logged in `docs/m20/`.

**Security.**

- **Production:** no production deployment in M20. Staging gets synthetic data only (never a copy
  of production; D-054 and D-056).
- **Secrets:** only in GitHub environments. No change to auth policy; `PASSWORD_RESET_LINKS`
  stays off unless approved.

**Architecture.** No new infrastructure beyond the documented free-tier staging (D-051 and
D-056). No schema change is expected. Any fix that needs one gets its own decision entry.

**Explicit exclusions.**

- Production deployment.
- Audio (candidate 2).
- Content expansion or review (candidate 3).
- New exercise types.
- Any change to XP, mastery, streak, scheduling, unlocking, placement, completion, auth or
  offline-authorization policy.
- Dependency major upgrades (#10, #11).

## F. Executive handover

- **Integration is verified.** `main` (`7103c01`) holds #48, #58, #61, #62 and #63. GitHub CI is
  green, and local CI passes: 350 unit, 238 integration, 51 e2e. Migrations are consistent (18).
  Nothing was ever deployed.
- **No new defect was found in the integrated code.**
- **The biggest gap is not code: HanziQuest has never been deployed.** The roadmap's pre-launch
  blockers (legal, staging, devices, screen reader) are still open.
- **Known issues:**
  - Firefox e2e has 3 advisory failures (2 page crashes, 1 offline).
  - No real screen-reader pass.
  - The encrypted backup workflow has never run.
  - The documented residual risks R-01, R-02, R-04 and R-05 are low and self-only.
- **Backlog:**
  - merge #46 and #47 (retarget #47);
  - update then merge #49, #51, #52 and #54;
  - merge #36 and #37 and rebase #7 to #9;
  - **hold** #38 (audit failure), #11 (TS 7 unsupported) and #10 (Node type mismatch);
  - decide #50 and #53.
- **Recommendation: M20 = Beta launch readiness.** Staging deploy, backups, Firefox, devices,
  screen reader, and landing the learner PRs. It's gated on owner approvals, and changes no
  protected policy.
