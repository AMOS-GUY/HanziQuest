# Product expansion sprint: audit and backlog (2026-12-05)

Audit of `main` at `2fdfb73` (tag `pilot-testing-v1`) before the expansion sprint. It's based on
the code, the schema (20 migrations), the tests (34 unit files, 30 integration files, 18 e2e
specs) and `docs/PROGRESS.md`. Each class lists what was actually found. "Implemented" means
code plus tests; "ideas" are not implemented.

## Feature inventory

### 1. Complete and verified (code + unit/integration/e2e tests)

- **Auth and accounts:** credentials sign-in, registration (invite-only in production, age and
  terms), session revocation, password change, account deletion, staff-issued reset links
  (off in production), rate limiting, audit log.
- **Authorization:** `requirePagePermission` / `assertPermission`, role definitions, proxy 404s
  for non-staff.
- **Curriculum as data:** validator, importer with provenance protection, preview, sources
  register, review workflow with fingerprints (M14-b), quality report.
- **Learning path:** level → unit → lesson, server-enforced states (locked, available, in
  progress, completed, tested out), placement test with cooldown.
- **Exercises:** recognition, meaning/pinyin choice, guided stroke quiz, free writing; server
  re-evaluation; idempotent `/api/attempts`; attempt context (D-085).
- **Handwriting engine:** identity gate, stroke count, order, direction, shape; synthetic
  baseline; recall vs technique policy; disputes; replay; confusable diagnostics.
- **Progress:** XP ledger with anti-farming, daily goals, streaks, five achievements, mastery
  (guided vs independent), SM-2-style schedule replayed from `AttemptCharacterResult`, review
  rounds, forecast, next-review wording.
- **Offline:** service worker (production builds), Dexie queue, lesson downloads, owner-bound
  queue, sign-out clearing, idempotent `/api/sync`.
- **Admin:** curricula, levels, units, lessons, characters, words, exercises; import UI; preview;
  publish/unpublish; revisions; users, roles, moderation; invites; feedback triage; handwriting
  lab; disputes; operations; content review.
- **Operations:** health/readiness, deployment markers, backups and drills, local-install check.

### 2. Implemented but incomplete

- **Vocabulary:** a word page exists (`/vocabulary/[id]`), but there was no word list, search or
  saved words.
- **Character pages:** stroke order and "used in" only; no personal history (fixed in batch 1).
- **Progress analytics:** 14-day XP chart, mastery counts, skills; no monthly view, review
  accuracy, or study time (study time needs session durations that are trustworthy).
- **Achievements:** five fixed ones; no levels, quests or weekly challenges.
- **Exercise variety:** listening-to-writing and character reconstruction need verified audio and
  content (blocked, M2).

### 3. Implemented but under-tested

- Real handwriting accuracy: 0 human samples (synthetic only). Thresholds stay unchanged.
- Firefox and physical devices/styluses (owner/testers).
- GitHub-hosted e2e on WebKit runs, but real iOS Safari isn't covered.

### 4. Missing

- Character library with search and filters; weak-character suggestions; per-character writing
  history (**built in batch 1**).
- Word list with search, saved words/collections.
- Monthly/calendar activity view and review accuracy on Progress.
- Learner levels, daily quests, weekly challenges, opt-in leaderboards.
- Reminders (would need a push or email service: owner approval).
- Teacher/classroom features, mock exams, audio (needs licensed recordings), i18n.

### 5. Broken

- None found in this audit. Known accepted risks stay as recorded in `docs/SECURITY.md` and
  PROGRESS (for example the admin not-found page streams with status 200, D-073).

### 6. Needs UX work

- Mobile bottom navigation had five fixed items; adding a sixth needed tighter spacing (done in
  batch 1, checked at 360 px by e2e).
- No route from Home to practise weak characters (added in batch 1).
- Character page title said "Stroke order" although it's the character's home page.

## Backlog (priority order)

| #   | Item                                                                                                                      | Batch | Status                                          |
| --- | ------------------------------------------------------------------------------------------------------------------------- | ----- | ----------------------------------------------- |
| 1   | Character library: search (hanzi, toneless pinyin, meaning), filters (new, learning, familiar, mastered, due, needs work) | C     | Done (batch 1)                                  |
| 2   | Per-character writing history with recall, technique and guided kept apart                                                | B     | Done (batch 1)                                  |
| 3   | "Needs work" rule and Home suggestions (deterministic, read-only)                                                         | A     | Done (batch 1)                                  |
| 4   | Word list with search and filter                                                                                          | C     | Done (batch 1, PR #77)                          |
| 5   | Progress: six-week calendar, recall accuracy from attempt results                                                         | E     | Done (batch 2)                                  |
| 6   | Saved words (needs a migration and an audit-free learner-owned table)                                                     | C     | Done (batch 3)                                  |
| 7   | Learner levels from the existing XP ledger (derived, no new rewards)                                                      | D     | Done (batch 2)                                  |
| 3b  | Weak-character practice round (`/practice/weak`)                                                                          | A/B   | Done (batch 4)                                  |
| 8   | Daily quests / weekly challenges (server-validated, idempotent rewards)                                                   | D     | Needs design: new XP reasons change the economy |
| 9   | Opt-in leaderboards                                                                                                       | D     | Needs owner privacy approval (D-079 spirit)     |
| 10  | Admin completeness checks per lesson                                                                                      | F     | Exists: /admin/content-quality (M7)             |
| 11  | Reminders, audio, i18n, classrooms                                                                                        | ideas | Need owner approval or licensed content         |

## Constraints that shape the backlog

- Nothing changes grading, mastery or SRS rules without evidence (handwriting thresholds,
  D-044, D-085). New features read the replayed records.
- No invented Chinese data: library and word lists show only imported, published content.
- New XP sources change the economy and the anti-farming caps: they need a decision entry
  before any quest pays XP.

## Delivered in this sprint

| PR  | Merge     | Content                                                                       |
| --- | --------- | ----------------------------------------------------------------------------- |
| #77 | `7fca555` | Character library, word list, writing history, needs-work suggestions (D-090) |
| #78 | `9206e7c` | Progress: activity calendar, weekly XP, recall accuracy, learner levels       |
| #79 | `6e63a11` | Saved words (D-091, migration `20261205095010_saved_words`)                   |
| #80 | `695a9d8` | Weak-character practice round (`/practice/weak`)                              |

## Delivered in V3 (2026-12-05)

| PR  | Content                                                                                    |
| --- | ------------------------------------------------------------------------------------------ |
| #82 | Fresh test database per integration run (D-092); character library in SQL (D-093)          |
| #83 | Review rounds most at-risk first, review dashboard, round summary (D-094)                  |
| #84 | Today's plan and reward-free weekly challenges on Home (D-095)                             |
| #85 | Tone shapes and Listen: recordings first, labelled device voice (D-096)                    |
| #86 | Practice checks: server-scored multiple choice incl. tones, not an exam (D-097, new table) |

Blocked or deferred work, with first steps: `docs/V3_PROPOSALS.md`.

## Additional ideas: assessment (before V3; see V3 above for what changed)

| Idea                            | Fits the architecture?                               | Blocker                                                                          | Verdict                      |
| ------------------------------- | ---------------------------------------------------- | -------------------------------------------------------------------------------- | ---------------------------- |
| Audio and listening exercises   | Yes (`Vocabulary.audioUrl`, exercise types)          | Needs licensed or recorded audio and a reviewer; no TTS service without approval | Wait for content             |
| Radicals and decomposition      | Yes (`Character.radical`)                            | Only from verified data (sprint rule); radical data is unreviewed                | Wait for reviewed data       |
| Character comparisons           | Yes (confusable pairs exist in M13 diagnostics)      | The pair groups await teacher review (M13 report)                                | Next after teacher review    |
| Mock exams                      | Partly (placement engine)                            | HSK tags need an approved official list (D-060)                                  | Blocked on owner approval    |
| Teacher and classroom           | Needs new roles, groups and privacy rules            | Owner product and privacy decisions                                              | Needs a design and decisions |
| Bulk imports                    | Exists (admin import with validation and preview)    | —                                                                                | Done before the sprint       |
| i18n                            | Possible (Next.js); all copy is inline English today | Large refactor; no translator                                                    | Later                        |
| Daily quests, weekly challenges | Yes, but new XP sources change the economy           | A decision on XP sources and caps                                                | Needs a decision entry first |
| Opt-in leaderboards             | Needs display names shown to others                  | Owner privacy approval (D-079 spirit)                                            | Blocked on owner approval    |
| Reminders                       | Needs push or email                                  | A new external service needs owner approval                                      | Blocked on owner approval    |
