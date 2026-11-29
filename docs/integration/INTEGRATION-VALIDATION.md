# Integration validation

Recorded on 2026-11-29. This file supersedes `integration-validation.md` (2026-11-28, in git
history), which records the #48 conflict resolution and the #58 update.

## Per PR

| PR  | Commit    | GitHub CI           | Local `ci:local` on that commit                                                      | Unit | Integration | Chromium e2e                   |
| --- | --------- | ------------------- | ------------------------------------------------------------------------------------ | ---- | ----------- | ------------------------------ |
| #48 | `dd6a7bb` | verify ✅ docker ✅ | 25 PASS / 4 BLOCKED / 2 NOT RUN, exit 0 (2026-11-28, after one re-run caused by I-1) | 342  | 231         | 51 passed, 0 flaky, 29 skipped |
| #58 | `30ae516` | verify ✅ docker ✅ | 25 / 4 / 2, exit 0 (2026-11-28)                                                      | 345  | 229         | 51 / 0 / 29                    |
| #61 | `fd60e6c` | verify ✅ docker ✅ | 25 / 4 / 2, exit 0                                                                   | 343  | 222         | 51 / 0 / 29                    |
| #62 | `70b99ba` | verify ✅ docker ✅ | 25 / 4 / 2, exit 0                                                                   | 346  | 222         | 51 / 0 / 29                    |

## All four together

A local branch, `main` + #48 → #58 → #61 → #62, merged in that order. It was not pushed, and was
deleted afterwards.

- **Merges:** all clean.
- **`DECISIONS.md`:** D-085, with #58's "validated time" title, then D-084, both complete.
- **`ci:local` on the merge (`43c5b67`), using #62's own runner:** **25 PASS, 4 BLOCKED, 2 NOT RUN,
  exit 0.**

  | Suite        | Result                             | Reconciliation                     |
  | ------------ | ---------------------------------- | ---------------------------------- |
  | Unit         | **350 passed**                     | `main` 342 + #58 3 + #61 1 + #62 4 |
  | Integration  | **238 passed**                     | 222 + #48 9 + #58 7                |
  | Chromium e2e | **51 passed, 0 flaky, 29 skipped** | —                                  |

  The migration drill passes, including step 2b (the M18 backfill).

- **#62 failure path on the same merge, with the database stopped:** exit **1**, "no step ran",
  and the message "ECONNREFUSED … is the local PostgreSQL running? Start it with
  `npm run db:local`".

## Review checks

### #48

- **Diff:** a completion guard in `completeLessonSession` (no published exercises means
  `conflict`), a publish guard in `setLessonStatus`, D-084, and `tests/integration/empty-lesson.test.ts`.
  The merge with `main` resolved the `DECISIONS.md` conflict by keeping both decisions
  (0 lines removed from either).
- **Policy:** no XP, mastery, scheduling, streak or placement change.

### #58

- **Preview practice:**
  - **No progression:** the preview path is unchanged from `main` (D-085,
    `attempt-context.ts`). Its 37-test matrix, including 7 adversarial offline tests, passes in
    the combination.
  - **Messaging:** "Preview practice: this doesn't count toward your progress.", with a unit
    test that rejects any promise of later credit.
- **Offline authorization:**
  - **Scope:** time evidence is scoped to learner, device and the lessons containing the
    exercise.
  - **Eligibility:** a download never grants it.
  - **Re-downloads:** `recordLessonDownload` sets `firstDownloadedAt` only on create.
- **Analytics (admin overview):**
  - raw practice and preview counts are labelled separately;
  - the pass rate uses counted attempts only;
  - "Active learners" counts all practice, which is raw activity, as before.
- **Migration:** #58 adds none. The drill's step 2b checks M18's backfill on a database at the
  previous schema.
- **Docs:** D-085 says "validated time". SECURITY.md and OFFLINE.md state that the device clock
  is trusted inside the window. That is the documented residual risk; nothing claims absolute
  timestamp trust.

### #59 (merged)

All 10 fixes are present on `main`: landing CTA, radio pattern, `useFocusOnChange` in onboarding
and placement, danger variant and token, form-field reference, touch targets, disputes test
isolation, decorative alt.

- **Protected areas:** its diff touches no file in `features/progress`, `exercises`, `learning`,
  `progression`, `assessment`, auth, `measurement`, `offline`, `prisma/`, `.github/`,
  `next.config` or `proxy.ts`.
- **Limits:** M19's own docs say no real screen-reader test was done and no performance claim
  is made.

### #61

- **Behaviour:** `normaliseCode` drops "HQ" only when it is a prefix (the compacted length is over
  10). Full codes normalise as before, so existing hashes stay compatible. No migration.
- **Format:** `generateCode` uses the same `BODY_LENGTH`.
- **Tests:** the new test fails on the old code and passes now. The invite-only registration e2e
  (`invites.spec.ts`) passes.

### #62 scenarios

| Scenario                | Evidence                                                                              |
| ----------------------- | ------------------------------------------------------------------------------------- |
| A healthy database      | `ci:local` exit 0, with all steps reported (above)                                    |
| B database stopped      | exit 1, cause and hint printed (on `70b99ba` and on the combination)                  |
| C database starting     | exit 1, "the database system is starting up; 57P03" (on `70b99ba`)                    |
| D empty-message error   | unit tests: `runExitCode([], "")` is 1, and `describeError(new Error(""))` is "Error" |
| E AggregateError        | unit test: the code, both inner messages and the hint are surfaced                    |
| F required step failure | unit test: exit 1                                                                     |
| G advisory failure      | unit test: still exit 0 (unchanged behaviour)                                         |
| H no steps              | unit test: `runExitCode([], undefined)` is 1; the summary says "no step ran"          |

No CI step or check was removed, and no test was weakened.

## Not performed

- **Docker build and run** (3 steps) and **`age` encryption:** BLOCKED, not installed locally.
  GitHub CI runs them, and they passed for all four PRs.
- **Firefox e2e:** advisory and not run locally. `main` has 4 known Firefox failures in GitHub
  CI.
- **The other open PRs** (#46, #47, #49 to #54, dependabot) were not re-validated.
- **No real screen-reader test.**
