# Integration handover

Recorded on 2026-11-29. This file supersedes `integration-handover.md` (2026-11-28, in git
history).

**No PR was merged by this mission, and nothing was deployed.** No production or staging data
was touched.

## State

- **`main`:** `0573af7`, with #59 and #60 merged.
- **The four focus PRs:** open, MERGEABLE and CLEAN, with green GitHub CI. Each has also passed
  local CI on its own head, and all four pass together.

## Classification

| PR                                                                   | Head             | Classification                                                                            |
| -------------------------------------------------------------------- | ---------------- | ----------------------------------------------------------------------------------------- |
| #48 D-084 empty lessons                                              | `dd6a7bb`        | **READY FOR OWNER MERGE**                                                                 |
| #58 M18 review                                                       | `30ae516`        | **READY FOR OWNER MERGE**                                                                 |
| #61 invite codes (I-1)                                               | `fd60e6c`        | **READY FOR OWNER MERGE**                                                                 |
| #62 local CI exit code                                               | `70b99ba`        | **READY FOR OWNER MERGE**                                                                 |
| #59 M19                                                              | merged `6a2ae56` | ALREADY MERGED                                                                            |
| #60 integration docs                                                 | merged `0573af7` | ALREADY MERGED                                                                            |
| #47                                                                  | `29e9f36`        | NEEDS FIX: retarget to `main` (its base `feature/m13-analysis-toolkit` is already merged) |
| #46, #49 to #54                                                      | —                | NEEDS REVIEW (not re-validated here; clean against `main`, 22 commits behind)             |
| #10, #11 (major bumps, including TypeScript 7), #7 to #9, #36 to #38 | —                | NEEDS REVIEW                                                                              |

## Recommended merge sequence (owner)

1. **#48.** It closes M17 F-05. It shares only `DECISIONS.md` with #58, and `merge-tree` is clean.
2. **#58.** If GitHub asks to update the branch after #48, accept: it merges cleanly.
3. **#61.** Independent.
4. **#62.** Independent; local tooling only.
5. This docs PR, at any point.

**How to merge each:**

1. Confirm its checks are green on GitHub. Its head may change if you update the branch.
2. Use **Create a merge commit**, as for previous PRs.
3. Don't delete the branch until `main`'s CI on the merge is green.

**Order:** steps 1 to 4 can happen in any order, because every pair and the four-way combination
merge cleanly and pass. This order closes the learner-facing defect first.

## Residual risks

- **Device time inside a legitimate offline window** is still trusted (D-085, documented).
- **Client-reported guided mistakes and hints** (pre-existing).
- **Legacy pre-M18 progress** isn't rewritten.
- **Time-zone changes** can shift "today" (M17 F-10).
- **Not verified here:** no real screen-reader test; Firefox e2e was not run locally.
- **The other open PRs are behind `main`** and need their own update and CI run before merging.

## Protected areas

Confirmed unchanged by this mission:

- XP, mastery, streaks, review scheduling, unlocking and placement.
- Completion, except #48's reviewed guard.
- Authentication and authorization, except #61's normalisation of the code format only.
- Analytics privacy, monetization, deployment, production data.

This mission changed only these documentation files.
