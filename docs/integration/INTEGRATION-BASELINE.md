# Integration baseline

Recorded on 2026-11-29 from GitHub and git, before any change. Nothing here is taken from
earlier handovers. This file supersedes the 2026-11-28 version (`integration-baseline.md`, in
git history).

## Repository

| Item          | State                                                                                                             |
| ------------- | ----------------------------------------------------------------------------------------------------------------- |
| `main`        | `0573af7` ("Merge pull request #60")                                                                              |
| Recent merges | #59 (M19) at 2026-11-28 05:01 UTC as `6a2ae56`; #60 (integration docs) at 06:22 UTC as `0573af7`                  |
| #59           | **Merged.** Not closed or replaced. `main`'s tree after the merge was identical to #59's reviewed head `b7e32b3`. |
| Working tree  | Clean, on `main`                                                                                                  |
| Deployments   | None: `deploy.yml` and `deploy-staging.yml` have never run                                                        |

## Focus PRs

| PR                      | Branch, head                            | Base, behind `main`                  | GitHub mergeable  | GitHub CI                                             | Reviews, comments, requests |
| ----------------------- | --------------------------------------- | ------------------------------------ | ----------------- | ----------------------------------------------------- | --------------------------- |
| #48 D-084 empty lessons | `fix/empty-lesson-completion` `dd6a7bb` | `6a2ae56`, 2 behind (docs only, #60) | MERGEABLE / CLEAN | verify ✅ docker ✅                                   | 0 / 0 / 0                   |
| #58 M18 review          | `fix/m18-review` `30ae516`              | `6a2ae56`, 2 behind (docs only)      | MERGEABLE / CLEAN | verify ✅ docker ✅                                   | 0 / 0 / 0                   |
| #61 invite codes (I-1)  | `fix/invite-code-prefix` `fd60e6c`      | `0573af7`, 0 behind                  | MERGEABLE / CLEAN | verify ✅ docker ✅                                   | 0 / 0 / 0                   |
| #62 local CI            | `fix/local-ci-fatal-exit` `70b99ba`     | `0573af7`, 0 behind                  | MERGEABLE / CLEAN | `verify` was running at the start, then ✅. docker ✅ | 0 / 0 / 0                   |

## Other open PRs found

These were inventoried but not re-validated by this mission. `git merge-tree` against `main` is
clean for all of them.

| PR            | Branch                                            | Behind `main` | Note                                                                                                            |
| ------------- | ------------------------------------------------- | ------------- | --------------------------------------------------------------------------------------------------------------- |
| #46           | `docs/m13-consistency-followup`                   | 22            | docs                                                                                                            |
| #47           | `feature/m13-toolkit-exploratory-label`           | 17            | **Base is `feature/m13-analysis-toolkit`, not `main`.** #34 is merged, so retarget it to `main` before merging. |
| #49           | `fix/a11y-page-headings`                          | 22            | practice pages' `<h1>` (M19 N-01)                                                                               |
| #50           | `docs/governance-update`                          | 22            | ruleset JSON (inactive) and docs                                                                                |
| #51           | `feature/learner-navigation`                      | 22            | nav and practice hub                                                                                            |
| #52           | `feature/home-learning-loop`                      | 22            | Home                                                                                                            |
| #53           | `docs/product-evolution`                          | 22            | docs                                                                                                            |
| #54           | `feature/m16-vocabulary-explorer`                 | 22            | explorer                                                                                                        |
| #7, #8, #9    | dependabot (GitHub Actions v7)                    | 136           |                                                                                                                 |
| #10, #11      | dependabot: `@types/node` 26 and **TypeScript 7** | 22            | major version bumps: review separately                                                                          |
| #36, #37, #38 | dependabot npm                                    | 22 to 39      |                                                                                                                 |

## Dependencies and overlap among the focus PRs

| Pair             | Shared files                                                                 | `merge-tree` |
| ---------------- | ---------------------------------------------------------------------------- | ------------ |
| #48 × #58        | `docs/DECISIONS.md` (#48 adds D-084; #58 changes only D-085's title wording) | clean        |
| every other pair | none                                                                         | clean        |

- **Excluded categories:** none of the four changes `prisma/` (schema or migrations),
  `package.json` or the lockfile, `.github/`, env files, Docker or deploy configuration, or
  `next.config`.
- **History:** every changed file's history shows only the owner (`AMOS-GUY`, "Amos Guy"). No
  collaborator's files are touched (Anesu's practice hub and quiz logic are untouched).
- **Secrets:** a scan of the added lines found nothing.

## Risks at baseline

- #48 and #58 are 2 docs-only commits behind `main`. They merge cleanly, so no update is needed.
- #62's GitHub `verify` was pending at the start. It passed later.
- #47 targets an old base branch.
