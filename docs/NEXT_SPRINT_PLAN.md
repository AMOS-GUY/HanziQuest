# Next development sprint: plan

Prepared on 2026-12-05 after the release-readiness pass (PR #88). Main was `26fc543`, plus #88 once
merged. The current pilot releases stay as they are:

| Release            | Commit    |
| ------------------ | --------- |
| `pilot-testing-v1` | `2fdfb73` |
| `pilot-testing-v2` | `51b555c` |
| `pilot-testing-v3` | `26fc543` |

A new sprint's work ships in `pilot-testing-v4`, and only after the 3-OS `local-install.yml` check
passes.

## Before the sprint starts (owner)

1. ~~**Secret scanning and push protection.**~~ Done on 2026-12-06 and verified (SECURITY.md).
2. **Anesu's PR #69.** "Admin Panel UI with TanStack and Recharts" is open since before V1, and it
   adds two dependencies. Decide whether to review, rebase or close it. Agents won't touch it
   without your decision.

## Engineering work that needs no owner decision (in priority order)

Each item lands as its own PR, with tests, through the required `verify` and `docker` checks.

1. **Dependency hygiene.** Done 2026-12-06 (see PROGRESS, "Dependency and stale-PR cleanup").
   - Triage the open Dependabot PRs (#7 to #11, #36, #38, #68).
   - Merge the green ones one at a time.
   - Fix or close the failing ones: TypeScript 7 (#11) and the dev and production groups (#36, #68).
   - Done when: no open Dependabot PR older than a week, and CI is green.
2. **Old open PRs.** #46, #47, #49 and #66 merged 2026-12-06; the rest wait for the owner.
   - Rebase or close #46 to #54, #64 and #66, all green but stale. Several may already be covered
     by later work (for example, #51 and #52 overlap with the library and plan work).
   - Done when: each one is merged, or closed with a reason.
3. **Offline review of downloaded lessons.** Done 2026-12-06 as review rounds downloaded from
   `/review` (D-104; see PROGRESS, "Offline review rounds").
   - Plan: [OFFLINE_REVIEW_PLAN.md](OFFLINE_REVIEW_PLAN.md). Starts after the cleanup (items 1 and 2).
   - Review rounds for characters from downloaded lessons, through the existing offline attempt
     queue.
   - The server replays them in order. Offline time is bounded as in D-085, so a stale device never
     moves a schedule backwards.
   - Done when: an e2e test runs offline review, reconnect, and checks the schedule matches an
     online run.
4. **Component data model (no learner UI).** Done 2026-12-07 (D-106, `docs/CHARACTER_COMPONENTS.md`),
   without the admin view: there is nothing to show until a source is registered.
   - The expand-only `Component` and `CharacterComponent` tables, with validation and the
     provenance rules (V3_PROPOSALS §1, steps 2 and 3).
   - An admin read-only view.
   - No import until the owner picks a source, and nothing learner-facing until review.
5. **Review reminder as a calendar file.**
   - A downloadable `.ics` file for the learner's chosen review time (V3_PROPOSALS §5).
   - No push service, no email, no new external service.
6. **Practice-check item quality report.**
   - An admin diagnostic flagging ambiguous questions, for example distractors with the same pinyin
     or the same meaning.
   - Diagnostic only: it never changes scoring.
7. **Firefox and WebKit e2e.**
   - Land #66 (the Firefox axe reload) and run the cross-browser projects in CI on a schedule.

## Owner decisions that unlock more (from V3_PROPOSALS)

| Decision                                               | Unlocks                                     |
| ------------------------------------------------------ | ------------------------------------------- |
| Decomposition source and licence; who reviews it (§1)  | Radicals, components and related characters |
| An approved official list (D-060, §2)                  | Mock HSK exams                              |
| An XP amount and weekly cap for challenges (§3)        | Challenge rewards                           |
| Privacy approval and an age rule for leaderboards (§4) | Opt-in leaderboards                         |
| A recording source or your own recordings (§7)         | Real pronunciation audio                    |
| Render and Neon sign-in (M20 onboarding)               | Online staging for testers                  |

## Rules that carry over

- Stage files by path, never `git add -A`; check `git status` before committing.
- Expand-only migrations. Never retag a pilot release. Never touch production.
- Send no message or invitation to testers. Never put Anesu's personal data in the repository.
