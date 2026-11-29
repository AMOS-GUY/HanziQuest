# M20 beta launch readiness: continuation report

Recorded 2026-11-30.

**Nothing was merged or deployed.** No secret, environment protection or production data was
touched.

**Legend:** **VERIFIED** (run and passed) · **REPRODUCED** (failure confirmed with evidence) ·
**SUSPECTED** · **NOT TESTED** · **BLOCKED**.

## Gate status

| Gate                        | Status                                                            | Evidence                                                                                                                            |
| --------------------------- | ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| 0 Baseline                  | **Passed**                                                        | `main` `7103c01`, clean tree, GitHub CI success, 18 migrations, 0 deployments ever                                                  |
| 1 Backlog                   | **Passed, awaiting owner merges**                                 | The learner PRs were updated to `main` and are green individually and together (below)                                              |
| 2 Cross-browser             | **Partly passed**                                                 | Chromium and WebKit green. Firefox crash: trigger isolated and fix opened (#66). Firefox offline: emulation limitation, documented. |
| 3 Staging preparation       | **Prepared, awaiting owner**                                      | `M20-staging-package.md`                                                                                                            |
| 4 Backup and recovery       | **Partly verified, BLOCKED on staging**                           | `M20-backup-recovery-plan.md`                                                                                                       |
| 5 Devices and accessibility | **Automated VERIFIED; real devices and screen reader NOT TESTED** | `M20-device-accessibility-plan.md`                                                                                                  |
| 6 Content                   | **Report only**                                                   | All PROVISIONAL. The M16 audit (`docs/m16/`) and the teacher-review plan in decision O-10 still apply.                              |
| 7 Owner decisions           | **Register prepared**                                             | `M20-owner-decisions.md`                                                                                                            |
| 8 Staging approval          | **STOPPED here**                                                  | Awaiting O-1 and O-2                                                                                                                |
| 9, 10                       | Not started                                                       | Need Gate 8                                                                                                                         |

## Gate 1: backlog

### Learner PRs: branches updated by merging `main`

These were merge commits, with no force-push. Each head's CI is fresh, on `main` `7103c01`.

| PR                                              | Head      | GitHub CI                 | Classification                                 |
| ----------------------------------------------- | --------- | ------------------------- | ---------------------------------------------- |
| #49 `<h1>` on practice and word pages           | `5d682e9` | verify ✅ docker ✅ CLEAN | **BETA BENEFICIAL**: ready for owner merge     |
| #51 Practice tab and hub in the learner layout  | `fc9b144` | verify ✅ docker ✅ CLEAN | **BETA BENEFICIAL**: ready                     |
| #52 Home: what you've learned, next achievement | `cece834` | verify ✅ docker ✅ CLEAN | **BETA BENEFICIAL**: ready                     |
| #54 Vocabulary Explorer (M16.1)                 | `4eea613` | verify ✅ docker ✅ CLEAN | **BETA BENEFICIAL**: ready. Not on `main` yet. |

**Combined local check:** `main` with all four merged in (commit `5417e74`, a local branch, not
pushed). `ci:local --fresh` gave **25 PASS / 4 BLOCKED / 2 NOT RUN, exit 0.**

| Suite        | Result                         |
| ------------ | ------------------------------ |
| Unit         | 364 passed                     |
| Integration  | 248 passed                     |
| Chromium e2e | 58 passed, 0 flaky, 30 skipped |

- **Pairwise merges:** all 6 pairs clean.
- **A first run failed:** type check, from stale `.next` route types left by the M19 dev server
  (`(practice)/practice/page`, which #51 moves). That's a local artifact; `--fresh` cleared it.

### Integrity review of the shared `practice-runner.tsx`

- **#49** adds a screen-reader-only `<h1>` per practice mode (none for the admin preview).
- **#52** adds an end-of-lesson sentence linking to Review.

Both are presentational only. Neither touches attempts, XP, mastery, schedules, achievements,
completion or unlocks. #52's new `getNextAchievement` is a read-only query.

### The other changes

- **#51** moves the practice page into the learner layout unchanged (a 100% rename), which adds
  the onboarding redirect.
- **#54:** this mission added a dated note (`4eea613`) to its doc, saying D-085 superseded its
  "free practice earns XP" finding.

### Other PRs

| PR                                                      | Head                                                         | Finding                                                                                                                                                                                                                                                                                  | Classification                                                                   |
| ------------------------------------------------------- | ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| #38 react-hook-form 7.92.0                              | `37bc6d9` (rebased by Dependabot after `@dependabot rebase`) | **Root cause:** its old lockfile pinned `effect` **3.20.0** (GHSA-7589-6fvf-x4pw, high, ≤ 3.22.0) through `@prisma/config`, a main-wide issue fixed by #45. **Now:** CI verify ✅, audit "found 0 vulnerabilities", lock `effect` **3.22.5**; the diff is only the react-hook-form bump. | **BETA BENEFICIAL**: ready for owner merge                                       |
| #10 `@types/node` 26                                    | `170d9cb`                                                    | **Open, never closed** (event log). The runtime is Node 24 (CI, Docker, local); the repo pins `@types/node` 22. Version 26 is ahead of the runtime.                                                                                                                                      | **DEFER**: untouched. The owner may prefer aligning to `@types/node` 24 instead. |
| #11 TypeScript 7                                        | —                                                            | Lint fails: installed `typescript-eslint` 8.73.0 supports `typescript >=4.8.4 <6.1.0`.                                                                                                                                                                                                   | **DEFER**: untouched. Revisit when typescript-eslint supports TS 7.              |
| #36, #37                                                | —                                                            | Green on an old base                                                                                                                                                                                                                                                                     | **BETA BENEFICIAL**: rebase, then merge                                          |
| #7, #8, #9                                              | —                                                            | 136 commits behind                                                                                                                                                                                                                                                                       | **DEFER**: rebase and test one at a time                                         |
| #46 docs, #47 label (targets the merged toolkit branch) | —                                                            | —                                                                                                                                                                                                                                                                                        | **DEFER** (#47 needs a retarget by the owner)                                    |
| #50 governance, #53 docs                                | —                                                            | —                                                                                                                                                                                                                                                                                        | **DEFER** (owner)                                                                |
| #64 M20 discovery doc                                   | —                                                            | docs                                                                                                                                                                                                                                                                                     | owner                                                                            |

## Gate 2: browsers

| Browser                                             | Result                                                                                   |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Chromium (desktop and Pixel 7)                      | **VERIFIED**: CI and local e2e green                                                     |
| WebKit desktop and iPhone (local, `main` `7103c01`) | **VERIFIED**: **55 passed, 0 failed, 25 skipped**, including offline and the axe audits  |
| Firefox (CI, advisory)                              | 3 failures on `main`, analysed below                                                     |
| Firefox locally                                     | **BLOCKED**: `browserType.launch: spawn UNKNOWN`, a missing VC++ runtime (decision O-14) |

**Firefox `accessibility.spec` crash (light and dark):** **REPRODUCED and trigger ISOLATED.**

- **Diagnostic:** draft #65, run `46293413655`, 5 variants:
  - axe on `/onboarding`, then continuing in the same document, **crashes** with or without
    reduced motion, and with no earlier pages;
  - without that audit, **pass**;
  - with a reload after it, **pass**.
- **Classification:** an axe-core × Firefox tooling incompatibility. **Not an app defect:** about
  ten other Firefox specs complete onboarding.
- **Fix:** **#66** reloads after the `/onboarding` audit. No audit is removed; Chromium is
  verified locally. #66's CI Firefox job is the confirmation, and was pending at writing.
- **Not isolated:** the deeper mechanism.

**Firefox `offline-progress`:** **REPRODUCED and cause DIAGNOSED.**

- **What's fine:** in Firefox the service worker is active and controls the page, and
  `hq-sw-1-shell` contains `/offline`.
- **What went wrong:** after `context.setOffline(true)`, `goto('/learn')` returned the **live**
  "Learning path" page. Playwright's Firefox offline emulation didn't take the service worker's
  network requests offline.
- **Classification:** browser emulation limitation. Chromium and WebKit pass the same test.
- **Not verified:** the app's Firefox offline behaviour, pending a real-device check. **No change
  was made.**
- **Owner choice:** keep it as an advisory failure, or skip it on Firefox with this documented
  reason.

**Reliability:**

- **Duplicate submissions, offline retry and partial batches:** covered by the D-085 and progress
  integration suites (VERIFIED).
- **Session expiry and suspension:** covered by `session-security` e2e (VERIFIED).
- **No new reliability defect found.**

## Gates 3 and 4

- **Staging:** the M11 architecture is preserved.
- **Verified gaps** (GitHub API, read only):
  - the `staging` environment has **no protection rules and no secrets**;
  - the `production` environment **doesn't exist** (`deploy.yml` would auto-create it
    unprotected).
- **Sentry isolation:** staging must leave `SENTRY_DSN` unset or use a staging-only DSN. It is the
  app's only outbound service.
- **Pricing ($0):** the historical estimate from 2026-11-11, **not re-verified**.
- **Backups:**
  - **VERIFIED in GitHub CI on synthetic data:** the encrypted `age` round trip, a wrong key
    refused, tampering refused, restore and verify.
  - **NOT VERIFIED:** the hosted `backup.yml` run, and a restore from a real artifact. Both need
    staging, and neither is claimed.

## Owner actions, in order

1. **Merge the green learner PRs:** #49 → #51 → #52 → #54. Then #38, and #66 once its Firefox job
   passes.
2. **Protect the environments** (staging package steps 1 and 2): staging gets a required reviewer,
   `main` only and no admin bypass; create `production` protected, with no secrets.
3. **Decide O-3 to O-8:** legal, age, retention, reset procedure, beta size and known limitations.
4. **Provision staging** (steps 3 to 6). Then **authorize the first staging deploy** (Gate 8).
   After that: `test:staging`, `backup.yml` on staging, and the restore drill.
5. **Run the device and screen-reader passes on staging.** Optionally install the VC++ runtime
   for local Firefox runs.

## PRs from this continuation

| PR                             | Change                                              |
| ------------------------------ | --------------------------------------------------- |
| **Opened #66**                 | test fix (Firefox crash)                            |
| **Opened and closed #65**      | diagnostic only                                     |
| **Updated #49, #51, #52, #54** | merged `main` in; #54 also got a doc note           |
| **#38**                        | Dependabot rebase requested through its own command |
| **Untouched**                  | #10, #11, #36, #37, #7–#9, #46, #47, #50, #53, #64  |
