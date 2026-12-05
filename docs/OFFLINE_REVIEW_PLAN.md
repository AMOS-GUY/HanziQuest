# Offline review of downloaded lessons: plan

Status: **planned, not started** (prepared 2026-12-06). This is item 3 of
[NEXT_SPRINT_PLAN.md](NEXT_SPRINT_PLAN.md). It changes no rule in D-085; it reuses it.

## Goal

A learner who has downloaded lessons can do a review round while offline. When the device
reconnects, the attempts sync through the existing outbox. The learner's schedule then ends up
exactly as if the same attempts had been made online at the same times.

## What exists today (main)

| Piece                   | Where                                                             | Relevant fact                                                                                                                                                               |
| ----------------------- | ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Local store             | `src/features/offline/client/db.ts` (Dexie `hanziquest`, v1)      | `outbox` (attempt, lesson.complete), `packages` (downloaded lessons with their `PracticePayload`), `meta`                                                                   |
| Upload                  | `client/sync.ts` → `features/offline/sync-service.ts`             | `processSyncBatch` submits each attempt through the normal attempt path                                                                                                     |
| Download record         | `features/offline/downloads.ts`                                   | `recordLessonDownload` keeps `firstDownloadedAt` per lesson and device                                                                                                      |
| Attempt context (D-085) | `features/exercises/attempt-context.ts`                           | offline time is accepted only after the session's `startedAt`, or the first download if the attempt names no session; 5-minute skew; 30-day maximum age                     |
| Review sessions         | `POST /api/sessions` `{ type: "REVIEW" }`, `learning/sessions.ts` | a review attempt must name a character the learner is reviewing (`LEARNER_REVIEWABLE_CHARACTER`)                                                                            |
| Schedule                | `features/progress/mastery.ts`                                    | mastery and SRS are **replayed** from `AttemptCharacterResult`, sorted by `occurredAt`. A late-arriving earlier attempt is placed in time order, never appended at the end. |
| Service worker          | `public/sw.js` (`hq-sw-1`)                                        | never caches signed-in pages; offline pages render from the client store                                                                                                    |

## Proposed design

1. **Review package on download (server).** When a lesson is downloaded, the package also lists
   the learner's review items whose characters are in that lesson: character, exercise ids and
   `dueAt` at download time. It's computed server-side from `LEARNER_REVIEWABLE_CHARACTER`, never
   from client state. Packages already carry the exercises, so no new content is needed.
2. **Start the review session while online.** The client starts a `REVIEW` session when it
   downloads (or on the last online visit to `/review`), and stores its id in `meta`. Offline
   attempts name that session, so D-085 bounds their time by the session's `startedAt`. If no
   session was started, attempts fall back to the first-download bound, as today.
3. **Offline review screen (client).** `/review` uses the stored items when offline: items due
   by the device clock, in the same priority order (`review/priority.ts` is pure and can run on
   the client for ordering only). Attempts go to the outbox as `type: "attempt"` with the session
   id. The client shows "saved, will sync"; it never shows a new schedule or XP computed locally.
4. **Sync and replay (server).** No new path: `processSyncBatch` → `submitAttempt` →
   `applyAttemptProgress` under the per-learner advisory lock. Replay orders by `occurredAt`, so
   the schedule matches an online run with the same times.
5. **Store version.** If the package shape changes, bump Dexie to `version(2)` with an upgrade
   that keeps the outbox. Bump `VERSION` in `public/sw.js` only if caching rules change (they
   shouldn't).

## Rules this must keep

- Never trust client values: the client sends answers and times only. XP, mastery and schedules
  come from the server replay.
- D-085 bounds apply unchanged. A device whose clock is before the session start (minus skew) gets
  the server's time, so a stale device can't move a schedule backwards.
- Preview practice of unreached content stays uncounted (`countsForProgress = false`).
- Outbox events stay per user; another account on the same device never uploads them.
- No new dependencies. No new external service.

## Acceptance (done when)

- **Integration:** the same attempts submitted (a) online and (b) offline-then-synced, with the
  same `occurredAt`, produce identical `ReviewSchedule` and `CharacterMastery` rows.
- **Integration:** an offline attempt older than the session start is re-timed to server time;
  one older than 30 days is rejected; neither moves `dueAt` earlier than the online equivalent.
- **Integration:** a late-synced earlier attempt is replayed in time order after a later online
  attempt.
- **E2E** (`npm run build` + Playwright, like `offline-v3.spec.ts`): download a lesson, go
  offline, complete a review round, reconnect, and check `/review` and the word page show the
  server's schedule.
- Unit tests for the package builder and the client queue order.

## Open questions (decide before coding)

1. Should a review round offline include items that become due **after** download? The proposal:
   yes, by the device clock, because the server re-times or rejects anything outside the bounds.
2. How many review items per package? The proposal: the lesson's characters only, which keeps the
   package small and private.
3. Does an offline review round count for the streak on the day it was made (device time within
   bounds) or the day it synced? Today's rule for offline lesson attempts uses the accepted
   `occurredAt`; the proposal keeps that.
