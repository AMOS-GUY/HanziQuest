# Engineering decisions

Newest first. Each entry: decision, why, consequences.

## 2026-12-07 — Shared offline candidate sets

**D-113 · The device stores each handwriting candidate set once per account, by content
address; downloads name it instead of carrying it.** The candidate set (stroke medians of every
character a level teaches) is the same in every lesson of a level and was 86% of all HSK 1
downloads (1,720,176 of 1,997,364 bytes, measured). `features/offline/candidate-sets.ts` gives a
set an id from its content (106-bit hash of the set sorted by character, plus its size), the same
on the server and the device. A download request names the ids the device holds; the server
sends `candidateSet: <id>` in the payload and the set beside it only when it isn't held. Dexie
version 6 `candidateSets` keeps one row per account and set. A download stores its set and
package in one transaction, and every download, update and removal deletes the sets no download
names in the same transaction. Packages and a review round stored before D-113 keep working with
inline candidates and are moved into sets by `compactDownloads`, one download per transaction.

- **Why:** the brief asked for the shared data to be stored once and removed only when no
  download needs it, with a safe, retryable migration. A content address needs no counters (what
  a set is used by is read from the packages), so a crash can't leave a wrong count, and an
  updated level simply gets a new set.
- **Kept per package:** exercises and stroke data. Stroke data repeats only 12 KB of 196 KB, and
  D-109 has the library and the stroke-order player read it from packages; moving it would
  change those for little gain.
- **No Dexie upgrade step:** hashing needs no database work, and a long upgrade blocks opening
  the database in every tab. Version 6 only adds the table; the migration runs afterwards and is
  idempotent.
- **Compatibility:** a request without `candidateSets` (a page still open from before the
  deploy) gets the old response, and the device accepts inline candidates from an older server.
  No server data or schema changes.
- **Consequences:**
  - All 16 HSK 1 downloads: 385,414 bytes instead of 1,997,364; stored packages and sets
    360,056 bytes instead of 1,971,874 (docs/OFFLINE.md, measured in Chromium).
  - The "Remove downloaded lessons" button in Settings now removes them one by one through
    `removeLesson`, so the library and the sets are cleaned up too (it deleted only packages).
  - The hash isn't a security boundary: a collision would only weaken the device's instant
    feedback; the server grades every attempt again.

## 2026-12-07 — Finished rounds are cleared before their summary

**D-112 · A finished practice run shows its summary only after the device clean-up has settled.**
`PracticeRunner`'s `onDone` may return a promise; until it settles (at most
`DONE_CLEANUP_WAIT_MS`, 5 s, `settleWithin` in `features/offline/resume.ts`) the runner shows
"Saving your round on this device…" instead of the summary and its links. The offline review
round returns `finish()` then `removeReviewPack()`; offline and online lessons return `finish()`.

- **Why:** main CI failed on `d992150` (run 47709974878, `offline-review.spec.ts`, failed on the
  first try and the retry). The summary appeared while the two clean-up writes were still
  running. Leaving at once committed the first (the run was cleared) but never started the
  second, so the used-up round stayed on `/offline` and could be written a second time. The
  failure page snapshot showed exactly that: the round listed with "Review" (no run) and 4 results
  queued. The same tree passed on the PR run: a timing race, not a content change. D-110 made it
  more likely: it added `drafts` to the review round's clean-up transaction.
- **Consequences:**
  - The e2e test holds a read-write lock on `reviewPacks` while Finish is clicked, and checks
    that the summary waits. It failed against a build without the fix.
  - A clean-up that fails or hangs never blocks the learner for longer than 5 seconds.

## 2026-12-07 — Curriculum validation

**D-111 · Content files are validated strictly, from their text, and the importer refuses
anything that fails.** Every object in the content format is strict: an unknown or misspelt
field is an error with its path (the top level may keep a `$comment`). Validation reads the
file's text first. A syntax error reports its line and column, and a key defined twice in one
object is an error, because `JSON.parse` would silently keep only the last definition. New
rules, each naming the record and field:

- pinyin form: text that isn't pinyin and two tone marks in one syllable are errors; a tone mark
  off the vowel the standard rule picks is a warning (`pinyin-check.ts`);
- levels: a level the framework doesn't have (HSK 2.0 above 6) is an error; an edition tag for
  another level than the file's is a "needs review" warning;
- traditional forms: a word's traditional form must agree with each character's recorded one
  (error); a form for a character with none recorded is a "needs review" warning;
- radicals must be one Han character or radical form; decomposition fields are refused (they come
  only from a registered components source, D-106);
- compatibility code points (not NFC) are errors; an example without its word is a warning, and
  tone numbers in its pinyin are an error.

The CLI, the quality report and Admin → Import use `validateCurriculumText`. The importer runs
the same content checks again and throws `ContentValidationError` before writing anything, so
no caller can skip validation.

- **Why:** a typo in an optional field was silently dropped, a character defined twice lost one
  definition without notice, and the importer trusted its callers to have validated.
- **Consequences:**
  - Validation never changes content; warnings go to a reviewer.
  - The starter file passes unchanged (3 existing warnings).
  - Content audit (2026-12-07): the starter has no traditional forms, radicals, examples or
    edition tags. They need a registered, licensed source and a reviewer, so they are reported
    as missing, not filled in (docs/CURRICULUM.md).

## 2026-12-07 — Handwriting persistence

**D-110 · Unfinished writing is kept on the device; every online attempt is written ahead to the
outbox; an online lesson continues its session after a reload.** The drawing of the exercise in
progress (strokes per character, the character being written, hint level, time spent) is saved
in Dexie version 5 `drafts` after every finished stroke, one draft per account and practice
context (`lesson:<id>` online, `offline-lesson:<id>`, `review:<sessionId>`). It is restored only
for the same exercise, characters and content version, within 30 days, after checking every point
(`features/offline/drafts.ts`). Checking or skipping deletes it. Before an online attempt is sent,
it is stored in the outbox as `sending`. The tab deletes it when the server answers, makes it
`pending` on a network failure, server error or expired sign-in (401), and deletes it on any
other refusal. One still `sending` after 45 seconds (the tab closed mid-request) is queued and
uploaded through `/api/sync` under the same event id. An online lesson keeps its place in `runs`
(kind `lesson-online`) with its session id. On return, `POST /api/sessions` with
`resumeSessionId` continues that session only if it is the learner's, for the same lesson, and
not finished (`resumeOrStartLessonSession`). Otherwise a new session starts and the lesson starts
over.

- **Why:** a reload, a closed tab or a browser restart lost the drawing in progress, and an online
  lesson restarted at exercise one. An attempt whose request was in flight when the tab closed
  was lost. Completion needs every exercise attempted in one session, so continuing the lesson
  has to continue its session.
- **Exactly once is the server's job:** `ExerciseAttempt.clientEventId` is unique, concurrent
  duplicates return the stored attempt (P2002), and XP rows have idempotency keys. A second
  delivery of the same attempt, whether direct then uploaded or both at once, changes nothing.
  Tested in `tests/integration/handwriting-persistence.test.ts`. The `sending` status only
  avoids needless second uploads; it isn't what prevents double counting.
- **Authority:** a draft is never graded, queued, synced or rewarded. The device still grades
  only for instant feedback (offline lessons, as before); XP, mastery, schedules and progress
  come from the server.
- **Consequences:**
  - Guided tracing (Hanzi Writer quiz) restarts its character after a reload. A stroke in
    progress (finger still down) isn't saved.
  - Two tabs on the same lesson share one draft (the last write wins).
  - Drafts are deleted on sign-out, on account switch and with their download.
  - Where IndexedDB is unavailable or full, practice works, the attempt is sent without the
    write-ahead copy, and the page says unfinished writing isn't kept.
  - Online review rounds, weak-character practice and single-character practice don't keep
    drafts (their round is chosen fresh on each visit).
  - Session start answers 200 with `resumed: true` when continuing, 201 for a new session.

## 2026-12-07 — Offline character library

**D-109 · Downloaded lessons carry their characters; the device keeps one library entry per
character.** A lesson download now also returns the lesson's characters from their existing
`Character` records, plus the lesson's words that use each one (`lessonLibrary`). The device
stores one entry per account and character (Dexie version 4 `library`), recording which
downloaded lessons need it. Removing a lesson drops it from each entry, and an entry goes only
when no downloaded lesson needs it. A fresh download replaces that lesson's part. Stroke order is
read from the downloaded packages, which already hold it, so it isn't copied. `/offline/characters`
searches by character (simplified or traditional), pinyin (tones optional) or meaning, and shows
a character's facts, stroke order and words.

- **Why:** learners asked to look characters up without a connection. Reusing the records the
  server already has keeps one source of truth. Nothing is derived on the device.
- **Consequences:** a download grows by about 0.4–1 KB per lesson. Packages from before this
  change have no characters until downloaded again; the lesson page offers "Update offline
  copy". Only characters of downloaded lessons are offline. Pronunciation, writing history and
  words of other lessons still need a connection, and the page says so. Outdated or withdrawn
  lessons are marked when online. The library is cleared on sign-out and on account switch like
  other downloads. Service worker `hq-sw-3` precaches the page. The level's candidate set (about
  105 KB) is still stored in every package; sharing it per level is the next size win.

## 2026-12-07 — Offline learning reliability

**D-108 · An offline run remembers its place; the offline page says exactly what works offline.**
The device stores the place of a downloaded lesson or review round in progress (Dexie `runs`,
store version 3): its results per exercise and queued attempt ids. A reload continues at the
first open exercise. Uploads record why they stopped (offline, sign-in expired, server problem)
and when the server last confirmed one. When online, the offline page checks downloaded lesson
versions (`POST /api/lessons/versions`) and marks outdated or withdrawn downloads. Downloads show
their size, can be removed (queued results stay), and the page shows storage use and can ask for
persistent storage.

- **Why:** restarting a review round after a reload queued the same characters twice, and a lesson
  restarted from exercise one. An expired sign-in looked like a lost connection. The offline page
  couldn't say a download was stale.
- **Consequences:** no server grading, scheduling or D-085 rule changes. The run is device feedback
  only; the server still grades every synced attempt. The version check reveals only versions of
  lessons the learner can see. New review rounds, practice checks, pronunciation and the library
  stay online-only, and the offline page says so.

## 2026-12-07 — Owner decisions and the component model

**D-107 · Owner decisions (2026-12-07).**

- **Historical e2e accounts: dry run only.** `npm run test-accounts` may be run to inspect them.
  It must not be run with `--apply`. Existing accounts are kept, including pilot records, the
  collaborator's account and staff-role accounts. Browser tests still delete only the accounts
  they create (D-103). The dry run on 2026-12-07 matched 1,440 accounts, 379 of them with staff
  roles. Nothing was deleted.
- **Recharts is approved** as a dependency for future admin analytics. It is used only where an
  admin chart is actually built, not added on its own.
- **Character components: the data model is approved** (D-106). The full radicals learning
  feature is not part of this approval.

**D-106 · Character components are a separate, source-gated model.**
The new tables are `Component`, `CharacterDecomposition` (one per character and script form) and
`DecompositionComponent` (ordered, with an optional role). A component that is also a character
links to that `Character` row. Every write must cite a registered source that provides
`components`. None is registered, so the tables stay empty. See `docs/CHARACTER_COMPONENTS.md`.

- **Why:** components are shared (one row, many characters) and ordered, and the same component
  can repeat. Simplified and traditional forms can be built differently. Deeper levels come from
  the component's own character, so no tree is duplicated. Gating writes on the source register
  makes guessed decompositions impossible rather than merely discouraged.
- **Consequences:** the migration is additive (new tables, enums, indexes and CHECKs only).
  Cycles are refused under an advisory lock. Reviewed rows are never overwritten. Before any
  learner UI, component rows must join the review fingerprint (v3). `Character.radical` stays as
  it is and isn't linked.

## 2026-12-06 — Curriculum quality

**D-105 · A recall prompt that two words would answer shows the other field too.**
When another word of the curriculum has the same pinyin (tones kept), the "pinyin → characters"
prompt also shows the word's meaning. When another word has the same meaning, the "meaning →
characters" prompt also shows its pinyin. `features/curriculum/ambiguity.ts` decides it, and
`buildLessonContent` applies it (importer and admin). Placement options never repeat a meaning.

- **Why:** 他 and 她 are both `tā`. The prompt showed only `tā`, so writing 她 for 他 was graded
  wrong, and the meaning was behind a hint that turns recall into guided practice.
- **Consequences:** the extra field is the curriculum's own data, not a hint, so it doesn't
  downgrade the attempt. Prompts change only for ambiguous words; existing databases get them on
  the next import or word-list save. Placement shuffles the same list as before and then skips
  repeated meanings, so every plan without a repeat is unchanged (grading regenerates plans from
  the assessment id). A placement check started before this change whose plan had a repeated
  meaning would be graded against the new options for that question; placement checks are
  short-lived, and the case needs two characters with the same meaning in one level.
  Audit: `docs/reports/2026-12-06-curriculum-audit.md`.

## 2026-12-06 — Offline review rounds

**D-104 · A review round is downloaded explicitly, with its session started online.**
On `/review`, "Download this round for offline" calls `POST /api/reviews/download`, which starts
a normal `REVIEW` session and returns the current round (the same due batch, at most 10, in the
same priority order as "Start review"). The device stores the round per account in Dexie
(`reviewPacks`, store version 2) and runs it from `/offline/review`. Attempts go through the
existing outbox naming that session; `processSyncBatch` grades them and replays the schedule.

- **Why:** the session's `startedAt` gives D-085 its lower time bound, so offline review times are
  accepted only after the download, and the server stays the only place a schedule changes. A
  round tied to the due batch (not to a downloaded lesson) is what the learner would get online.
- **Consequences:** the device shows "saved, will sync" only; it never shows a schedule or XP it
  computed. A finished round is removed from the device; characters that become due after the
  download aren't added (download a fresh round online). A round already completed online, or an
  attempt timed before the download, is rejected and stays rejected. Another account on the
  device never sees the round (`adoptAccount`, `prepareSignOut`). The offline home page shows what
  is waiting to sync and what the server refused, and lets the learner remove refused items. The
  service worker caches `/offline/review` (`hq-sw-2`). The open questions in
  `OFFLINE_REVIEW_PLAN.md` are answered there.

## 2026-12-06 — Dependency and stale-PR cleanup

**D-101 · A repository secret guard covers what GitHub's scanning can't.**
GitHub has no DashScope / Model Studio pattern, and the 2026-12-05 incident was a file added and
removed inside one PR. `scripts/check-secrets.mjs` runs in `verify` on every tracked file and on
every commit of a pull request, and as an opt-in pre-commit hook (`npm run hooks:install`).

- **Why:** push protection only knows supported providers, so a DashScope value passes it. A
  check on the final tree alone would miss an add-then-remove inside a PR.
- **Consequences:** a PR that adds any `DASHSCOPE_*` value, a Model Studio workspace endpoint or a
  common credential format fails the required `verify` check. Findings never print values.
  Placeholders (`REPLACE_ME`, empty, `${…}`) pass. The rules live in the script; tests build their
  fake secrets at run time. It complements GitHub's scanning; it doesn't replace revoking a leaked
  credential.
- **Correction recorded with it:** the incident's file held a workspace endpoint URL, not an API
  key, so the earlier "revoked (401)" finding is withdrawn (SECURITY.md).

**D-103 · End-to-end test accounts are disposable and removed by their own run.**
Each Playwright run sets `E2E_RUN_ID`; `uniqueEmail` writes it into every address
(`e2e-<run>-<label>-<ms>-<n>@hanziquest.test`), and the global teardown deletes that run's
accounts through `npm run test-accounts` (`features/operations/test-accounts.ts`).

- **Why:** 1,412 accounts had built up in the development database, 375 of them with staff roles.
  Matching on the creation time alone could delete accounts from a run that is still going.
- **Safety:** only the exact e2e address shape is selected. Pilot-tester invites are excluded
  whatever the address. Hosted URLs and marked databases (staging, production) are refused. Each
  batch is re-checked inside its transaction and writes one audit entry with a count (no
  addresses). Learning data goes through the existing cascades; audit entries, reviews, feedback
  and handwriting samples keep a cleared user link, as with self-deletion.
- **Historical accounts:** `npm run test-accounts` is a dry run; deleting them with `--apply` is
  left to the owner.

**D-102 · Dependabot skips TypeScript majors and `@types/node` above the runtime's major.**
TypeScript 7 is outside typescript-eslint's supported range, and `@types/node` must match Node 24
(CI, Docker, guides). Both ignores are in `.github/dependabot.yml` with the condition for lifting
them. `@types/node` moves to 24.x (PR #90).

## 2026-12-05 — Release-readiness pass after V3

**D-100 · The admin lessons list shows readiness, with the content-quality rule.**
`lessonReadiness` (`features/curriculum/quality.ts`) is the one pure rule. The content-quality
report and `/admin/lessons` both use it, and it matches the publish guard in `setLessonStatus`:

- **"Can't publish":** no published exercise.
- **"Check":** introduces characters but has no free-writing exercise.

The list gains a title search and Published / Drafts / Needs attention filters. It is read-only:
publishing still goes through `setLessonStatusAction` (permission `curriculum:publish`, audit
entry), and nothing about authorization changed.

**D-099 · A practice check survives a lost connection; offline, the V3 pages fall back.**

- If submitting or starting a check can't reach the server, the form stays and shows a message:
  nothing was submitted. Framework navigation (`redirect`, `notFound`) is rethrown with
  `unstable_rethrow`.
- Answers in progress are kept in `sessionStorage` per check id. The server already keeps the
  open check (`getOpenCheck`), so a reload restores both. Storage holds only option indexes the
  learner chose, never correct answers, and is cleared after a successful submit. Nothing is
  scored offline.
- `tests/e2e/offline-v3.spec.ts` checks three things:
  - Home, Review, Checks, Characters and Words show the offline practice page when offline;
  - an interrupted check submits once after reconnecting;
  - writing done offline syncs into the SQL character library and Home.

**D-098 · The word list runs in SQL.** Search, the Saved filter, curriculum ordering
and pagination (60 per page) are one parameterised statement in `getWordList`.

- It reuses the character library's `searchCondition` (D-093) with word columns. Words have no
  alternative readings.
- Visibility joins mirror `LEARNER_VISIBLE_LESSON`.
- An integration test compares searches, with and without the Saved filter, against the old
  in-memory algorithm, including paging and an archived curriculum.
- `/vocabulary` shows "N of M words · page X of Y" with Previous and Next links.

## 2026-12-05 — HanziQuest V3 (practice checks)

**D-097 · Practice checks are low-stakes, server-scored self-checks, not exams.** `/checks`
(`features/assessment/practice-check.ts`) asks 10 multiple-choice questions on characters from
lessons the learner has completed or tested out of:

- a character's meaning;
- its pinyin;
- the character for a meaning;
- its tone (one-syllable readings only, from the tone marks).

There is an untimed mode and a timed mode (2 minutes).

How it is scored:

- **Server-side.** Questions, options and answers are chosen with a CSPRNG and stored in the new learner-owned table `PracticeCheck` (expand-only migration `20261205134919_practice_checks`, cascades with the account).
- **No answers in the browser.** It receives prompts and option texts only. Answers are revealed after submission.
- **Scored once.** Submission is a conditional single update.
- **Owner only.** Another learner's id gives not_found.
- **Server clock only.** A late timed submission is still scored, and marked over time.
- **No ambiguous questions.** Distractors never share the answer's displayed text, and "which character means X" never offers a second character with the same meaning.

It awards no XP, changes no mastery or review schedule, and claims no level or certificate. The page says it isn't an HSK or mock exam and that the content is provisional. D-060 still blocks HSK tags and mock exams.

Like saved words (D-091), checks are the learner's own data and carry no audit entries.

## 2026-12-05 — HanziQuest V3 (pronunciation)

**D-096 · Pronunciation: tone shapes from the pinyin, recordings first, the device voice clearly
labelled.**

Character and word pages show each syllable's citation-tone contour. The contour comes from the tone marks already in the curriculum, using the standard five-level values 55, 35, 214 and 51, with neutral tone shown as a dot. Each syllable's tone is named for screen readers. A caption says that tones change in connected speech; tone sandhi isn't applied.

"Listen" plays the content's own recording (`Vocabulary.audioUrl`) when there is one, labelled "Recording". Otherwise it uses the device's own Mandarin text-to-speech voice, if the device has one:

- Cantonese voices are excluded, and on-device voices are preferred;
- it is labelled as a computer voice, not a native-speaker recording, that can get tones wrong.

With neither, nothing is shown, so audio never blocks learning. Nothing plays by itself.

No audio files were added or generated, no external speech service is called, and speech recognition isn't used. Recordings remain a content gap: they need a licensed source and the owner's approval (D-060 rules apply to them as content).

## 2026-12-05 — HanziQuest V3 (Home plan and challenges)

**D-095 · Today's plan and weekly challenges are deterministic and reward-free.** Home shows
"Today's plan" (`features/learning/plan.ts`):

- due reviews first;
- then the next lesson;
- extra practice for characters that need work;
- the daily XP goal.

Steps are ticked from today's own records: a review done, a lesson finished, the goal met. Steps that don't apply are left out.

"This week" shows three challenges that reset on Monday in the learner's time zone:

- write from memory on 3 days;
- remember 15 distinct characters in reviews;
- finish 2 lessons.

The owner hasn't approved new XP sources (V3 brief), so challenges have no reward. `CHALLENGE_REWARDS` is `{ active: false, xp: 0 }`, nothing reads it, and tests pin that computing challenges awards nothing. Activating rewards needs an owner decision and a server-side award path with its own anti-abuse review.

No new data is collected, and no durations are shown, because device time is untrusted. Engineering choice within the V3 brief.

## 2026-12-05 — HanziQuest V3 (review)

**D-094 · Review rounds put the most at-risk characters first; intervals don't change.**
`features/review/priority.ts` ranks due reviews by:

- lateness relative to the interval (capped at 3);
- weak recall (1 − success rate);
- repeated mistakes (3 or more lapses, +0.5);
- a technique fault on the last recall (+0.25).

Ties go to the earlier due time, then the character id. `getDueReviews` scans up to 500 due schedules and takes the first round from that ranking.

The review page now shows:

- due now and over a day late;
- a review streak (days in a row with a review, which survives until the day ends);
- reviews and remembered share over 30 days;
- one deterministic suggestion;
- the characters forgotten repeatedly, linked to guided practice.

The round summary lists the characters missed in that round.

Why not change intervals or ease: mastery and schedules are replayed from every attempt (D-020). A new formula would silently move every learner's existing schedule and mastery level on their next attempt, and change the pinned measurement findings. That needs retention evidence from real use and the owner's agreement. Ordering changes none of it: no schedule, mastery or XP value changes, and offline sync is unaffected because the queue is never stored. Engineering choice within the V3 brief.

## 2026-12-05 — HanziQuest V3

**D-093 · The character library runs in SQL.** Search (hanzi, pinyin with or without tones, v
for ü, meaning), status filters, curriculum ordering and pagination (60 per page) are one
parameterised statement in `features/learning/library.ts`. Tone folding is a `translate()` over
a fixed list of tone-marked vowels, the SQL twin of `pinyinKey`; search terms are bound
parameters compared with `strpos`, so `%` and `_` are literal. The visibility joins mirror
`LEARNER_VISIBLE_LESSON`, and an integration test compares every filter and a range of searches
with the old in-memory algorithm (kept in the test as the reference), including an archived
curriculum. Existing indexes cover the joins (`LessonCharacter.characterId`, the mastery and
schedule keys); substring search scans the visible characters, which is cheap at thousands of
rows. A trigram index would need the `pg_trgm` extension and is deferred until the curriculum is
that large. The word list still filters in memory.

**D-092 · Every integration run starts from a fresh test database.** `tests/integration/
global-setup.ts` drops and recreates the test database (`WITH (FORCE)`) before `migrate deploy`.
It refuses anything that isn't on localhost, whose name lacks "test", or isn't a plain
identifier. Why: capped, oldest-first queries (the dispute queue) and whole-table analyses (the
handwriting lab) failed on a local database that had accumulated data from earlier runs. Tests
still isolate themselves inside a run with unique identifiers. Consequence: never point
`TEST_DATABASE_URL` at a database whose data you want to keep.

## 2026-12-05 — Product expansion sprint

**D-091 · Saved words are learner-owned bookmarks, without audit entries.** New table
`SavedWord` (expand-only migration `20261205095010_saved_words`, primary key
`(userId, vocabularyId)`, cascades with the account and the word). Saving needs the word to be in
a lesson the learner can see; unsaving is always allowed. Both are single idempotent statements,
rate-limited with the learning limiter, capped at 2,000 per learner
(`features/learning/saved-words.ts`). Why no audit entry: like attempts, a bookmark is the
learner's own data with no effect on anyone else, grading, XP or progress; the audit rule covers
staff and protected mutations, and auditing every toggle would flood the log. Words whose lesson
is later hidden stay saved but drop off the list. Not exported anywhere and not in analytics.

**D-090 · "Needs work" is a read-only rule over the replayed mastery record.** The character
library, Home suggestions and the character page call a character "needs work" when the learner
has written it from memory at least once and either recalls it less than 60 % of the time or
their latest judged recall had a stroke order or direction fault. Mastered characters never
need work, and characters never written from memory are "new", not weak
(`features/learning/library-rules.ts`). Why: the sprint asks for weak-character
recommendations without a competing scheduler. Consequences: suggestions link to the existing
character practice; nothing reorders or changes the review schedule, XP or mastery, and the
threshold is a display choice that can change without a migration or replay. Engineering
choice within the sprint brief, not an owner decision; open to change after pilot feedback.

## 2026-12-03 — M20 staging pilot

**D-089 · Staff reset links are on for the staging pilot, and only there.** The owner asked on
2026-12-04 for a secure, owner-assisted way to recover a pilot tester's account that doesn't
use another slot. A new account can't be the answer: it would use the second of the two
lifetime slots (D-088). The D-045/D-047 staff-issued reset link already meets the brief, so
nothing new is built:

- `render.staging.yaml` sets `PASSWORD_RESET_LINKS=on`. `render.yaml` (production) is
  unchanged, so production keeps them off until the owner approves the procedure for it.
- The `docs/SECURITY.md` procedure applies, and is approved for the staging pilot only. On
  staging the only staff account is the owner's Super Admin, so the owner issues every link.
- The link resets the existing account: no invite, no registration, no ledger row. Tested in
  `tests/integration/d088-pilot.test.ts`; the staging acceptance suite runs the whole flow with
  a synthetic learner.
- The tester registers with an email address they read, so the owner can verify the request
  by a reply from that address and send the link there.
- Accepted limitation (unchanged from D-047): whoever creates a link could use it. The audit
  log records both creation and use.

**D-088 · The D-086 pilot is enforced in code (owner decisions D1, D2, D3).** Decided by the
owner on 2026-12-04, after the D-087 gap review. Implemented in the PR that adds this entry.
Technical controls only: the legal review items of D-087 stay open, and `LEGAL_VERSION` is
unchanged.

- **Invite purposes** (`BetaInvite.purpose`, expand-only migration):
  - **`SYNTHETIC`:** may be multi-use; registration needs an `@example.test` email (D-056). Never
    uses a pilot slot. The staging acceptance suite uses one.
  - **`PILOT_TESTER`:** single-use, expires in 1-7 days, Learner only, and takes one lifetime
    pilot slot when redeemed.
  - **`GENERAL`:** the existing D-041 behaviour and the default for existing invites. Refused on
    staging, at creation and at registration. Production refuses `PILOT_TESTER`.
- **Lifetime limit of two testers (D1)** (`features/invites/pilot-capacity.ts`):
  - **Counted** in `PilotTesterRegistration`, a ledger written in the registration transaction
    with no link to the User. Deleting an account never frees its slot; replacing a tester needs
    separate owner approval.
  - **Reserved:** unused, unrevoked, unexpired pilot invites. Expired or revoked unused invites
    release their reservation.
  - **Creation** needs registered + reserved < 2; **redemption** re-checks registered < 2 inside
    the registration transaction. Both take one PostgreSQL advisory lock, so concurrent requests
    are serialised. A failed registration rolls back and uses nothing. Synthetic accounts never
    count.
- **Pilot testers stay `LEARNER` only.** `setUserRole` (the server boundary) and the seed refuse
  any staff role for an account registered with a pilot invite. Pilot close finds testers by that
  registration history, not by their current roles.
- **Registration.** `registerUser` itself requires the age (16+) and terms confirmations, for
  every caller. On staging an invite is always required, whatever `REGISTRATION_MODE` says.
- **Feedback deletion (D2).** New permission `feedback:delete`, held by `SUPER_ADMIN` only.
  - **There is no `ADMIN` role** in this codebase, so no other role holds it. SUPPORT, MODERATOR
    and CURRICULUM_EDITOR keep triage (`feedback:manage`) only. The owner confirmed this on
    2026-12-04: Super Admin is the only deletion authority and no new role is added.
  - One item, or every item an account sent, with a fixed reason (`DATA_SUBJECT_REQUEST`,
    `CONTAINS_PERSONAL_DATA`). Checked in the action and the service.
  - Each deleted item gets a `feedback.delete` audit entry with its kind, status, date, the
    reason and the scope. Never the message, page, browser or staff note.
- **Retention (D3).** The automatic D-087 job runs on staging only. It never runs on production,
  even when called directly; `ops:prune --approved` refuses a production database. Production
  retention needs a separate owner decision.
- **Staging operations.**
  - `npm run staging:ops:pilot-close` reads the direct URL from `.env.staging.local`, like the
    other staging scripts. It is a dry run unless `--apply` is given, and refuses any database
    not marked `staging` (production, unmarked or unknown).
  - `staging:db:inspect` stays read-only and also counts audit records and feedback older than
    90 days, expired rate-limit records, and the pilot slots.
- **No external error reporting on staging.** Staging refuses to start with `SENTRY_DSN` set
  (the value is never printed), and the reporter never sends from staging.
- **Unchanged:** D-056 to D-087, the minimum age, retention periods, legal wording, operator,
  contact and research exclusion. Gate 8 still applies. Nothing was deployed.

**D-087 · Pilot privacy notice, minimum age 16, and the approved retention schedule (owner
decisions O-3, O-4, O-5).** Decided by the owner on 2026-12-03 for the D-086 pilot. Implemented
in the PR that adds this entry; `LEGAL_VERSION` is bumped only after the owner reviews the
documents and the implementation together.

- **Operator and contact.** The operator and the privacy and security contact are in
  `features/legal/operator.ts`. They're shown on the privacy notice, terms and beta guide.
- **Minimum age 16 (O-4).**
  - **Registration:** requires "I confirm that I am at least 16". The sign-up action enforces it
    on the server (`registrationConfirmationErrors`), not only the browser.
  - **Recorded:** `Profile.ageConfirmedAt` and `ageConfirmedMinimum`.
  - **Self-declaration only:** no date of birth is collected.
  - **Undecided:** whether 16- and 17-year-olds need more safeguards depends on the jurisdiction.
    It's open for the owner, and registration of external testers waits for it.
- **Handwriting research is excluded from the pilot.**
  - **Writing is learning data only:** grading, progress, reviews and disputes.
  - **No research:** no lab recruitment, samples or research consent, and no replay or tuning of
    the checker on pilot data.
  - **Unchanged:** the M12 lab code and its historical data. The lab stays staff-only.
- **Retention (O-5), `APPROVED_RETENTION`:**
  - **Audit records and feedback: 90 days.** Deleted automatically, after start-up and daily
    (`retention-job.ts`), only in a hosted deployment whose database is ready for it.
  - **Pilot accounts and their learning data:** deleted within 30 days after the recorded pilot
    end (`npm run ops:pilot-close`).
  - **Encrypted backups: 30 days** (artifact retention).
  - **Expired rate-limit records:** deleted automatically. The shared store now keeps an HMAC of
    each key, never an email or IP address.
- **Account deletion is described as it really works.**
  - **Learning data** is deleted at once.
  - **Audit records** keep the account id, IP and user agent, unlinked, until they're 90 days old.
  - **Feedback** stays unlinked until it's 90 days old.
  - **Backups** keep the account until they expire.

  No retention exception was added.

- **Unchanged:** D-056 and D-086, including the two-tester limit, invite-only registration and
  `LEARNER` only. Gate 8 still applies.

**D-086 · A two-tester staging pilot is allowed, with conditions (owner decision O-15).**
Approved with conditions by the owner on 2026-12-03. It's a narrow exception to D-056, which
otherwise stands: staging stays synthetic apart from this pilot. The plan is
`docs/m20/M20-tester-access-plan.md`.

- **Who:** at most two explicitly authorized external testers.
- **Access:** invite-only, with single-use codes that expire in 1–7 days.
- **Role:** `LEARNER` only. No admin or staff role.
- **Before registration:** a minimum privacy notice and testing terms are presented.
- **Age:** a minimum age is set explicitly.
- **Retention:** a retention and deletion policy is documented and implemented.
- **Data:** only what testing needs. No real payments, and no unnecessary sensitive personal data.
- **Review:** the pilot is reviewed before any expansion beyond two testers.

**Scope.** This doesn't authorize public registration, a general beta, production access, or
unrestricted collection of real-user data.

**Consequences.**

- **Testers stay blocked** until the prerequisites are met: privacy notice and terms (O-3), minimum
  age (O-4), retention (O-5), and the staging protections and provisioning.
- **Not authorized by this decision:** no deployment. Gate 8 still needs separate explicit
  authorization.
- **What exists today:**
  - draft privacy and terms pages (`LEGAL_VERSION = "2026-11-beta-draft-1"`);
  - registration requires accepting the terms;
  - the privacy page still has a placeholder for the minimum age;
  - `ops:prune` exists, but no retention periods are chosen or scheduled.

## 2026-11-28 — M18 progression integrity

**D-085 · Progression comes only from reached content, at a validated time, in a fitting session.**
Approved by the owner on 2026-11-28, after the M17 audit (`docs/m17/`). Implemented in M18
(`docs/m18/`), in `features/exercises/attempt-context.ts`, which every attempt passes through.

- **F-01, preview practice (Option B).**
  - Learners may look at, watch and practise characters from lessons they haven't reached. They
    get full handwriting feedback.
  - Such an attempt is stored with `countsForProgress = false` and has no other effect: no XP,
    mastery, schedule, daily activity, goal, streak, achievement, completion or unlock. It
    writes no character results, so it is never credited later.
  - An attempt counts when a reached, visible lesson contains the exercise, or when every
    character it asks for is taught in some reached, visible lesson. That makes shared
    characters count wherever they are reached.
  - The server decides. Client flags are ignored.
- **F-02, time.**
  - Online attempts take the server's time. The client's claim is kept in `clientOccurredAt`
    for diagnostics, and a wrong browser clock is never a reason to refuse.
  - Offline attempts keep the device's time only from the server-recorded start of offline
    access: the session's start, or the device's first download of the lesson
    (`firstDownloadedAt`, never moved by re-downloads), minus 5 minutes of skew. Earlier is
    refused, the future is clamped to now, and the 30-day limit stays. With no record, the
    server's time is used.
  - Mastery replay, schedules, streaks, caps and goals use only this validated time.
- **F-06, session context.**
  - A named session must be the learner's and not finished.
  - A lesson session must contain the exercise.
  - A review session only takes free writing of characters the learner is reviewing (a
    schedule or a placement check).
  - An optional `lessonId` must match.
  - Completion, including offline re-attachment, counts only the lesson's own counted attempts.
- **Unchanged:** XP values and caps, mastery and SRS rules, completion requirements, unlocking,
  streak rules and placement.
- **Not rewritten:** progress earned before M18 through locked practice or backdating.
- **Residual risk:** within a legitimate offline window, the device clock is still trusted (see
  `docs/m18/M18-security-review.md`).

## 2026-11-21 — Learning integrity

**D-084 · A lesson with no published exercises can't be completed or published.** Authorized
by the owner on 2026-11-21.

- **The defect (reproduced):** with no published exercises, both completion guards passed
  vacuously (0 exercises remaining; 0 of 0 genuinely attempted). Two authenticated requests
  marked such a lesson COMPLETED with no attempt. The learner got 50 XP (lesson 20, first-lesson
  achievement 20, daily goal 10), and the next lesson unlocked. The offline sync path did the
  same. The UI never offered it, and the quality check already reported such a lesson as an
  error.
- **Completion:**
  - `completeLessonSession` refuses (`conflict`) when the lesson has no published exercises.
    It's the one function behind the API route and offline sync, where the event is rejected
    and not retried.
  - A session completed before the fix stays idempotent and grants nothing more.
  - Completions already granted are left alone: changing them would be a separate data
    decision.
- **Publishing:**
  - `setLessonStatus(…, "PUBLISHED")` needs at least one published exercise. This follows the
    quality check's error rule, and the existing rule that publishing a curriculum needs a
    published lesson.
  - Unpublishing is always allowed.
  - Unpublishing exercises can still empty a published lesson, but the completion guard covers
    that case.
- **Unchanged:** XP amounts, reward rules, mastery, streaks, review scheduling, placement
  (`TESTED_OUT` grants no XP) and the importer.
- **Tests:** `tests/integration/empty-lesson.test.ts`. Five of its seven tests fail without the
  fix.

## 2026-11-20 — M13 protocol statistical review

**D-083 · The M13 sample-size proposal is withdrawn and replaced by power-based requirements.**
An independent re-check (M13_VALIDATION_PROTOCOL.md §13).

- **What was right:** the exact bounds, writer-level intervals, repeat caps and exclusions.
- **What was wrong:** "≥ 30 writers, ≥ 600 wrong-character samples" (D-082).
  - It isn't defensible. At the protocol's own ρ floor of 0.10, 600 samples over 30 writers are
    worth about 207 effective samples, fewer than the 299 that even a perfect result needs.
  - It ignored power. At 408 effective samples (three looks), an engine whose true rate is
    0.25 % passes only about 22 % of the time.
- **What it takes to demonstrate wrong-character acceptance ≤ 1 %** with 80 % power, if the true
  rate is 0.25 %:
  - 775 effective samples in one look, or 1,100 with three looks;
  - roughly **75–160 writers** at 20 samples each, depending on ρ and the number of looks.
- **What a study of about 30–40 writers can do:** estimate each rate honestly, detect a failing
  engine, and show the ≤ 3 % level.
- **The choice of claim** is an owner decision: an estimation study, a confirmatory study, or
  one then the other (recommended).
- **Also fixed:**
  - Mode A (validate the unchanged engine) needs no split.
  - After tuning (Mode B), claims rest on a test cohort that must meet the requirement itself.
  - Test data is read only at planned looks, and any tuning burns it.
  - The looks follow the planned writer count.
- **Applied across the docs (2026-11-21):** the lab's `MIN_SAMPLES` (300 / 300 / 15) is a floor
  before tuning, necessary but not sufficient. HANDWRITING_VALIDATION.md, HANDWRITING.md,
  ROADMAP.md, M12_PILOT_PROTOCOL.md and M13_HANDWRITING_DIAGNOSTICS.md now say so. The lab page
  and the report carry a fixed caveat; no metric or grading changed. Tuning rule 3 ("two thirds /
  one third") now points to the §5 study design. The replay harness's split (D-069) is diagnostic,
  not the study split. Before the first session: M13_VALIDATION_READINESS.md.

## 2026-11-19 — M13 engineering preparation

**D-081 · Handwriting disputes are evidence, never corrections.** Learners can dispute a
handwriting result (HANDWRITING_DISPUTES.md).

- **Input:** a structured reason, explicit consent each time, no free text. One per attempt,
  within 14 days, 10 a day.
- **Learning untouched:** a dispute never changes the result, score, XP, mastery, schedules,
  streak or the attempt. Tests snapshot all of them. There is deliberately **no** score
  correction mechanism: a correction would change learning history.
  - If one were ever wanted, it would need its own decision.
  - It would be a new, audited record beside the original, never an edit.
  - It would need owner approval.
- **Reviewers:**
  - They need `handwriting:review-disputes` (Super Admin, Curriculum editor).
  - They see the ink without learner identifiers.
  - They can't review their own disputes.
  - Every transition is a single conditional update, and is audited without ink.
- **Stuck claims:** a claim left behind by a deleted or idle reviewer (7 days) can be taken
  over. The security review found claims could otherwise get stuck.
- **Not validation samples:** disputes are self-selected, so they only point at failure modes.

**D-082 · M13 validation protocol (draft, owner decisions pending).** M13_VALIDATION_PROTOCOL.md.

- **Unit of analysis:** the writer.
- **Intervals:** writer-level cluster bootstrap. Zero-event cells use the exact bound on the
  effective n (n / design effect).
- **Repeats:** at most 2 samples per writer for each (character, condition).
- **Split:** by writer, 50 % training, 25 % validation, 25 % test. Test writers are locked by
  hashed code before analysis, and looking burns them.
- **Looks:** three pre-planned looks (15, 25 and 40 writers) with Bonferroni-adjusted one-sided
  bounds.
- **Proposed minimum:** ≥ 30 writers; ≥ 600 wrong-character, ≥ 300 structural and ≥ 300 correct
  samples. This replaces "300 / 300 / 15 writers", which assumed independent samples.
  **Withdrawn:** this minimum and the look schedule are superseded by D-083. The 50 / 25 / 25
  split now applies only after tuning (Mode B); validating the unchanged engine needs none.
- **Excluded:** synthetic ink, `TEST` codes, `@hanziquest.test` and disputes. No study is
  started.

## 2026-11-19 — M15 measurement, analytics foundations, first run

**D-079 · Learning measurement from stored records; aggregate-only, off until approved.**

- **Engine** (`features/measurement`): computes the metrics in M15_MEASUREMENT.md from records
  the app already keeps. It collects no new data and adds no tracking. It reads only through
  `readOnlyClient` (moved to `lib/database`), so it can't change learning history.
- **Replay observer:** the metrics reuse the scheduler's replay through an optional observer. The
  replay's results are identical with or without it (tested on random and stored histories).
  No scheduling, scoring or streak rule changed.
- **Cohorts:** fixed ISO signup weeks only. There's no current week, no date ranges and no
  totals across weeks.
- **Population:** every account that isn't deleted, holds no staff role and isn't
  `@hanziquest.test`.
  - Suspended accounts are counted, so suspending someone can't single them out by
    differencing (tested).
  - Residual risk: a staff-role grant or revocation changes membership. It's rare,
    Super-Admin-only and audited.
- **Disclosure:**
  - k = 5 by default. It's a safeguard, not an anonymity claim.
  - Values are suppressed on learners, not events.
  - Event-level values are withheld when one learner contributes more than half.
  - The interval buckets have complementary suppression.
  - A suppressed value carries no numbers.
- **Activation:**
  - `/admin/learning` requires `analytics:read` and stays off unless `LEARNING_ANALYTICS=on`. It
    has no navigation entry, and production start-up warns when it's on.
  - The owner decides activation, together with the privacy wording and `LEGAL_VERSION`
    (M15_PRIVACY_PROPOSAL.md). Neither is changed.
- **Overview:** a suppressed version of the admin overview's 7-day learner figures is prepared
  (`overview.ts`) but not wired in.

**D-080 · First run and the way back.** From a recorded walkthrough of both onboarding paths,
skipping and taking placement, on desktop and phone. No screen scrolls sideways.

- **Fixed:**
  - A new learner's review page said "You're all caught up" over a week of zeros. It now says
    nothing is scheduled yet, hides the forecast and links to a lesson.
  - "Characters learned" counted only familiar or mastered characters; it's relabelled.
  - The placement result explains when a unit is skipped.
  - Home now says when the next review is due ("tomorrow at 09:05"), in the learner's time zone,
    from the existing schedule. The review page uses the same wording.
- **Deferred:**
  - The lesson-complete screen doesn't say when the characters come back. Its client doesn't
    receive the schedule, and the home and review pages now say it.
  - "220/20 XP" once the daily goal is far exceeded: goals were out of scope.
  - Placement length (18 questions) and the 18-exercise first lesson: no evidence they cause
    drop-off yet. M15's funnel will show it.

## 2026-11-14 — M14-b independent audit

**Review status: what each value means and who sets it.**

| Status      | Meaning                                                                             | Who moves an item here, and when                                                                                                                                                                                                                         |
| ----------- | ----------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PROVISIONAL | No current approval of this exact version                                           | Everything starts here: creation, every import (D-074) and any edit. The system returns an item here, audited, when its version changes or (with `--reconcile`) its sources stop supporting its level. A reviewer returns it here by requesting changes. |
| REVIEWED    | One content reviewer approved this exact version                                    | A holder of `curriculum:review` (Content reviewer, Super Admin) who didn't change or import this version, when its sources are registered, owner-approved and may supply readings and glosses. A curriculum also needs every item REVIEWED or higher.    |
| VERIFIED    | A second, different reviewer approved the same version, with known licences (D-075) | A holder of `curriculum:review` other than the REVIEWED approver, who didn't change or import the version, while the REVIEWED approval is current, with every source's licence known. A curriculum also needs every item VERIFIED. No role is exempt.    |

The only code that raises a status is `setVerification` in `recordReview`. Other writers:
creation and edits (always PROVISIONAL or unchanged), the importer (PROVISIONAL on create; never
touches an existing curriculum's status, D-077), and reconciliation (only lowers).

**D-076 · Fingerprint v2.** v1 left out what learners see but a reviewer approves: stroke
outlines (only the medians used for grading were hashed), the character's assets with their
source and licence, and a word's audio URL. v2 includes them, and the prefix changed so a
version label never silently changes meaning. Compatibility: a v1 approval no longer matches, so
it shows as changed and reconciling returns it to PROVISIONAL, audited. None can exist in a real
environment: approvals need an owner-approved source, and the register has none. No data
migration. Verified field by field in `content-status.test.ts`, including what must not change a
fingerprint (status, review stamps, publication status, timestamps).

**D-077 · Audit fixes in the review workflow.**

- **Re-import no longer demotes silently.** The importer set an existing curriculum's
  verification to the file's value (always PROVISIONAL), so an identical re-import erased an
  approval with no audit entry. It no longer touches it; reconciling demotes, audited, only if
  the version changed.
- **"Changed since approval"** compared `jsonb` snapshots with `JSON.stringify`; `jsonb` reorders
  keys, so nested objects (examples, assets) were reported as changed. Now canonical JSON.
- **Double submits:** a request for changes identical to the item's latest decision (reviewer,
  version, note) is refused, so a double click records one decision and one audit entry.
- **Confirmation after a decision:** the page now confirms what was recorded (read back from the
  database) and moves focus to it. Before, an approved item left the "Open" list with its own
  success message, and keyboard focus was lost. The redirect is built only from validated
  values.
- **Honest descriptions:** learner status descriptions say who approved (a content reviewer; two
  independent reviewers for VERIFIED), not that they were teachers: the system can't know that.
- **Content CLI:** arguments are parsed strictly (`scripts/lib/content-args.ts`). Unknown
  options and a second file are errors, and each run prints the file it uses.

**D-078 · Backups read every row exactly once.** `db-backup` paged with
`ORDER BY 1 LIMIT 1000 OFFSET n`. Where the first column repeats (join tables such as
`UserRole`), rows tied across a page boundary could be written twice while another was skipped.
A restore drill on the local test database (2,397 `UserRole` rows) produced a backup with a
duplicate row that `db:restore` refused. Each table is now read through one cursor in the
backup's snapshot, ordered by its full primary key, and the rows written must equal the
snapshot's count. Pre-existing since M10; any production database with about 1,000 or more
accounts would have been exposed.

**Limitations kept (LOW):**

- CLI and seed imports have no actor and write no audit entry, so the self-review rule can't
  attribute them. Running them needs database credentials, which already allow anything.
- Identity is by account: a reviewer who deletes their account and registers again is a new
  account to the independence rule.
- A withdrawn source returns a VERIFIED item to PROVISIONAL, not REVIEWED (conservative).
- Correction to the M14-b report of 2026-11-13: CI does cancel superseded runs on the same ref
  (`cancel-in-progress: true`). It didn't affect any reported result.

## 2026-11-13 — M14-b review workflow

**D-070 · Learners see the edition and an honest status.** The Learn page, the lesson page and
the admin preview name the edition ("HSK 2.0 edition", "HSK 3.0 (2021) edition", "HanziQuest
course") and always say "not official HSK material". The status comes from `verificationLabel`:
REVIEWED shows as "Reviewed (not yet verified)", distinct from VERIFIED. Before this, anything
not VERIFIED showed "Provisional content", so reviewed content would have been mislabelled.

**D-071 · Verification is changed only by reviewers, through the review queue.**

- **Role:** a new least-privilege role, `CONTENT_REVIEWER`, holds `admin:access`,
  `curriculum:read` and the new `curriculum:review`. It can't edit, publish or import.
- **Permission:** `curriculum:review` belongs to Super Admins and Content reviewers only;
  curriculum editors don't get it.
- **Edits:** verification isn't a form field. Server-side, new content starts PROVISIONAL and
  edits can't change verification, whoever the actor is.
- **Role rows:** no migration inserts data. Restores need an empty, migrated target, and local
  CI caught an earlier version that inserted the role row in a migration (`db:restore` refused
  it). The seed creates every role, and granting a role creates its row from `ROLE_DEFINITIONS`
  if it's missing (`setUserRole`), so existing databases need no re-seed.

**D-072 · An approval covers one exact version.**

- **History:** `ContentReview` keeps every decision with a fingerprint of the reviewed version:
  canonical JSON of the content and provenance, SHA-256. Character fingerprints include stroke
  data; word fingerprints include their composition and example; curriculum fingerprints include
  the structure and every item's fingerprint.
- **Submitting:** the reviewer submits the fingerprint they saw. A different current version is
  refused.
- **Self-review:** refused. That means any audited change, structure change or import of the
  version by the reviewer since the last approval.
- **Sources:** approval follows the import source rules (registered, owner-approved sources that
  may supply readings or glosses; VERIFIED needs known licences).
- **Curricula:** a curriculum needs every item approved at its level.
- **Invalidation:** every edit path and the importer call `reconcileReviews`, which returns
  approved items whose version changed to PROVISIONAL, with an audit entry.
- **No deletion:** review rows are never updated or deleted. They have no foreign key to the
  item, so the history outlives edits.
- **Lock order:** see D-073.

**D-073 · Review integrity under concurrency (audit after the first PR run).**

- **Lock order:** `lockForReview` comes first in every path that writes reviewed content:
  approvals, requests for changes, and edits to characters, words, curricula, levels, units,
  lessons and lesson words. It takes a shared global review lock, then per-item locks (items
  before curricula, each sorted), before any row is written. Structure edits used to lock after
  writing. That was still correct, because reconciling reads after locking, but it broke the
  documented order.
- **Imports and `--reconcile` lock exclusively.** An import writes rows before it knows which
  items it touches, and then reconciles every row above PROVISIONAL: an import can change shared
  characters and words that other curricula teach too. That read is complete only with no
  approval in flight. The exclusive lock is load-bearing. With it made shared as an experiment,
  the import races failed in round 0: an approval stayed on changed content, and a transaction
  was rejected. The cost is small: an HSK 1 Starter import holds the lock for 0.9–1.6 s
  (measured locally), and approvals now have the same 30 s limit as edits.
- **No duplicate approvals.** Approving a version already approved at that level or higher is
  refused and writes nothing. Two reviewers racing record one approval. Raising REVIEWED to
  VERIFIED is a new decision. The same version can be approved again after an invalidation,
  when content returns to an earlier state.
- **The level must match.** An item is "approved" only if its latest approval's level equals its
  status. An import that declares a higher status isn't covered by a lower approval: it shows as
  "status without a review record".
- **Withdrawn source approvals.** The register is a deployed file, not database data. Under the
  current register, the queue and progress show affected approvals as stale ("sources no longer
  support this level"). `npm run content:provenance -- --reconcile` previews and `--apply`
  returns them to PROVISIONAL, audited with no actor. Edits and imports check versions only, so
  a register change takes effect in one explicit, previewable step.
- **Tests:** `tests/integration/review-concurrency.test.ts` races approval vs edit, approval vs
  import, edit vs edit, reviewer vs reviewer, approve vs request changes, curriculum approval vs
  structure edit, and edit vs import. Each race has its own `REVIEW_RACE_ROUNDS` (default 10). The
  approval start is staggered so both orders occur. With 50 rounds locally, every race passed,
  and the approval committed first in 24 to 32 of the 50 rounds of each approval race. An
  invariant is checked after every round: nothing above PROVISIONAL without an approval of its
  exact version, at its level. The suite also covers repeated approvals, source withdrawal, and
  rollback (a failed import keeps its approvals; a refused approval writes nothing).
- **The recorded role is the one that grants review.** Someone who is both a Curriculum editor
  and a Content reviewer approves as `CONTENT_REVIEWER`. Before this fix, the history named
  their first admin role.
- **Self-review is conservative.** Any audited action by the reviewer on the item since the last
  approval counts, including publishing. That never lets an author approve, at the cost of
  sometimes needing a second reviewer. (D-075 narrows the window to the current version.)
- **Permission-denied admin pages stay a "soft" 404.** Rechecked. The proxy answers non-staff,
  suspended and revoked sessions with a real 404 for everything under `/admin`, including
  server-action requests. Staff without one specific permission get the not-found page with
  status 200: `admin/loading.tsx` wraps every admin page, so `notFound()` runs after the
  response has started. No protected content is sent. The correct fixes are to drop the admin
  loading UI, or to duplicate per-route permissions in the proxy. Both cost more than the
  status code is worth, so neither was done.

**D-074 · Content files may only declare PROVISIONAL (owner decision, 2026-11-13).** This
closes the last way to get REVIEWED or VERIFIED without the review workflow.

- **Schema:** `curriculum.verification` and every example's `verification` must be PROVISIONAL.
  Any other value fails validation with "Content files may only declare PROVISIONAL. REVIEWED
  and VERIFIED are assigned through the review workflow". Nothing is downgraded silently.
- **Importer:** `importCurriculumContent` checks again before its transaction and throws
  `ContentStatusError`, a `DomainError`. Nothing is written, even for a caller that skipped
  validation.
- **Routes covered:** the admin validate and import actions, `content:import` and
  `content:validate`, the seed, and tests. All of them go through both checks.
- **The one way up:** `setVerification` in `recordReview`. Every other write sets PROVISIONAL or
  lowers a status: creation, edits, imports and reconciliation.
- **Tests:** unit (schema), integration (validator, importer with validation skipped, the CLI),
  and e2e (the admin import).
- **Also fixed:** `scripts/content.ts` ignored a file path given first, so
  `content:import -- my.json` imported the default file. It was found by the CLI test.

**D-075 · VERIFIED needs two independent reviewers (owner decision, 2026-11-13).**

- **First step:** a reviewer approves PROVISIONAL → REVIEWED.
- **Second step:** a different reviewer approves REVIEWED → VERIFIED. Verifying needs a current
  REVIEWED approval of the exact current fingerprint, and the verifier must not be the
  reviewer who recorded it. Otherwise it's refused. A deleted reviewer account can't be the
  verifier.
- **No role exemption:** these rules apply to every role. Super Admins can't skip REVIEWED or
  verify their own review.
- **Self-review:** neither reviewer may have changed or imported the version. The window now
  starts at the last approval of a different version. Before this fix it started at the last
  approval of any version, so once someone approved REVIEWED, the author could have verified
  their own version. The new test caught this.
- **Audit:** each step is a separate `ContentReview` row and audit entry, with its own reviewer.
- **Requirements:** the source and licence requirements apply to VERIFIED.
- **Invalidation:** a content change or a withdrawn source approval returns the item to
  PROVISIONAL, so both approvals stop applying.
- **Curricula:** a curriculum is verified by the same two steps, once every item is VERIFIED.
- **Tests (`content-status.test.ts`):** same-reviewer refusal (Super Admin included), skipping
  REVIEWED, an author verifying, independent success with two audit entries, a stale
  fingerprint, an unknown licence, a content change, a withdrawn source, and the curriculum.
  Plus two races, 50 rounds each locally. Two second reviewers record exactly one VERIFIED.
  First review vs verification: both orders occurred (verification refused in 25 of 50), and
  every VERIFIED followed another reviewer's REVIEWED.

## 2026-11-13 — M13 handwriting diagnostics

**D-066 · Handwriting diagnostics are read-only and never change grading.** The confusable suite,
the import diagnostics and the replay harness use the unchanged engine. They don't touch
thresholds, identity rules, candidate sets, XP, mastery or SRS. Replay goes through a client
that refuses every write. Findings are recorded (F1–F8) for an owner decision rather than fixed,
because each remedy changes how learners are graded.

**D-067 · Confusable pairs carry their provenance; results carry `source: "synthetic"`.** There
is no universal look-alike list. Groups are tagged roadmap-m13, m12-pilot-lookalike or
engineering-screen (not teacher-reviewed). Every result records the engine version and a
configuration fingerprint, and is labelled synthetic, so it can't be mistaken for human
evidence.

**D-068 · Import diagnostics are advisory.** The confusable check is shown in the import preview
and the content CLI, and never blocks or alters an import. The candidate set is the file's
characters, matching what learners at that level are checked against.

**D-069 · Lab-sample held-out split is by participant.** `sha256(code)` decides it, so no writer
is in both sets. Reports carry counts, never participant codes. With fewer than the validation
minimums, the report says it isn't sufficient rather than producing an estimate.

## 2026-11-12 — Erasure ledger safeguards, feedback, public repository

**D-062 · Restored databases are gated until the signed erasure ledger is applied.**
`db:restore` commits a pending `ErasureLedgerGate` row before loading any data, so an
interrupted or failed restore stays blocked. Readiness returns 503 while any gate is pending,
and deploys and monitors already depend on readiness. The ledger is canonical, counted,
checksummed and HMAC-signed with an owner-held `ERASURE_LEDGER_KEY`. The key lives in the
owner's password manager, with a sealed paper copy stored apart from the ledger. It is never in
Git, the database, backups, the platform or logs. The ledger is verified before any write and
applied in one transaction that clears the gate. **There is no unsigned path:** a gate clears
only through a verified ledger. An earlier draft's audited "clear without a ledger" command was
removed before release; its unused columns await a contract migration. Exports merge, never
shrink or move dates later, and keep the previous file. A lost ledger is rebuilt, signed, from
the live database, later backups or the paper record. Re-applying is idempotent and keeps the
first erasure date.

**D-065 · Restore verification uses its own disposable database.** `backup.yml` restored into
the database it also used as `DATABASE_URL`, which `db:restore` refuses, so it would have failed
on its first run. It now restores into a separate `hq_restore_verify` database on the runner,
after `db:check-restore-target` has refused any target that could be the backup source, the
app database or a hosted database. Owner-authorised, narrowly scoped: triggers, environment
protection and secrets are unchanged.

**D-063 · Pilot feedback stays on paper.** Feedback isn't linked to participants, and pattern
matching can neither find every identifying entry nor safely delete matches. Erasure only
counts entries that contain the code, and that count isn't described as erasure. In-app pilot
feedback needs a participant-linked model first.

**D-064 · Commits use the GitHub noreply address.** The repository is public. Earlier commits
expose the owner's personal email in author metadata. History isn't rewritten without the
owner's approval (it changes every SHA and breaks PR links). This repository's git config now
uses the noreply address.

## 2026-11-12 — Public repository, CI restored, erasure review

**D-061 · Erasure is re-applied after restores from an erasure ledger.** Backups taken before an
erasure still hold the samples, and the drill proved a restore brings them back. Erased codes
(code, reason, date; no handwriting) are exported to a ledger kept outside the repository and
re-applied to any restored database before it serves traffic, through the same erasure code
path. The tool refuses to write the ledger inside the public repository except under ignored
folders. Feedback is never erased by pattern (it could match unrelated learner text); erasure
reports matching entries for review instead. Erasure isn't described as complete until the
checklist in M12_ERASURE_REVIEW.md is done.

## 2026-11-12 — M12 pilot privacy and M14 provenance infrastructure

**D-057 · Pilot consent is a versioned record, and the form's approval is a code gate.**
`PilotParticipant` (code and status only) and `PilotConsent` (form version, signing time,
recording staff account, revocation). Samples link to both and are recorded only under an
unrevoked acceptance of the current version, checked inside the recording transaction under a
row lock. While `ownerApproved` is false for the current form
(`features/handwriting/consent.ts`), only `TEST…` codes can be given consent, so real
handwriting can't be collected until the owner approves the form through a reviewed change.

**D-058 · Erasure deletes handwriting, redacts audit content and keeps a tombstone.** Erasing a
code (withdrawal or end of retention, `handwriting:erase`, Super Admin only) deletes all its
samples, including pre-M12 rows matched by code, replaces the content of their audit entries
with a redaction marker, revokes consent and blocks the code for good. The code, status and
consent rows stay as the record of consent and withdrawal; they hold no handwriting. Exports,
backups, feedback entries and the paper key are outside the app's reach and are handled by
procedure (M12_PILOT_PROTOCOL.md section 8).

**D-059 · Free text is removed from the lab.** Observations and styles are fixed lists, and the
recording schema is strict, so an unknown field (including `notes`) is rejected. The `notes`
column stays for pre-M12 rows (expand, then contract) and is erased with the participant.

**D-060 · Curriculum sources are registered; edition tags need an approved official list.**
`content/sources.json`, bundled at build time, records each source's licence, what it may
supply and the owner's approval. Content files cite ids; validation rejects unknown ids and
fields a source may not supply. PENDING sources may back PROVISIONAL content only. HSK level
tags are nullable (null means no claim) and need an approved `OFFICIAL_LIST` entry, so none
exist yet. Review metadata stores a role, never a name.

## 2026-11-11 — M11 staging preparation

**D-053 · Every deployment names itself (`APP_ENV`).** `staging` or `production`, fatal if
missing or invalid on Render (`RENDER=true`). Local production builds (e2e, smoke) may leave it
unset. It drives the health `environment`, `env` in every log line, a runtime "Staging"
banner (read from `/api/health/live`, because the image is built once) and the database check.
Staging with `REGISTRATION_MODE=open` is fatal. Values still holding `REPLACE_ME` are fatal.

**D-054 · The database carries its environment (`DeploymentMarker`).** A single row, written once
by `db:environment --mark` on a new, empty database during its first deploy. It is never
changed by tooling. Readiness returns 503 when the marker is missing or differs from
`APP_ENV`. The deploy and backup workflows check it before touching the database. This catches
a mis-pasted URL (staging ↔ production) and production data restored into staging, because
the backup carries the "production" marker. An additive migration with no FKs.

**D-055 · One reviewed deploy workflow for both environments; staging before production.**
`_deploy.yml` is called by `deploy-staging.yml` and `deploy.yml`. Each GitHub environment
holds its own secrets under the same names, so a job only ever sees its own. The preflight
checks:

- the commit is on `main`
- `verify` and `docker` are green for that SHA
- for production, a successful staging deployment of the same SHA

Migrations run from the workflow (direct URL) before the Render hook, which deploys the exact
SHA (`?ref=`). Render's pre-deploy step isn't used: it isn't available on free instances, and
one migration path is simpler. Readiness still blocks code on an old schema, as with a manual
Render deploy.

**D-056 · Staging is free and synthetic.** Render Free with Neon Free, $0
(M11_STAGING_ARCHITECTURE.md). The accepted limits are cold starts, 6-hour history and 100
CU-hours, which suspends compute rather than billing. Only synthetic accounts
(`@example.test`) and the seeded staging admin exist there. The acceptance suite is HTTP-only
and refuses a server reporting `production`. Restores now also compare per-table checksums
before committing, so a tampered backup is rejected, not restored.

## 2026-11-11 — M10 production infrastructure

**D-048 · Liveness and readiness are separate probes.** `/api/health/live` never touches the
database and is the container HEALTHCHECK, so a database outage doesn't get healthy instances
restarted. `/api/health` is readiness: it returns 503 while any migration shipped with the
build is unapplied, unfinished or failed. The platform's deploy check uses it, so new code
never serves on an old schema. A database ahead of the code, as after a rollback, stays ready
(migrations are additive).

**D-049 · A fatal configuration exits the process.** A throwing `register()` is only logged by
Next.js ("Failed to prepare server") and the process keeps running. The check now lives in
`instrumentation-node.ts` and calls `process.exit(1)`. New fatal checks in production:

- a placeholder `AUTH_SECRET`
- `AUTH_TRUST_HOST` not `true`
- a non-PostgreSQL `DATABASE_URL`
- an out-of-range `TRUSTED_PROXY_HOPS` or `DATABASE_POOL_MAX`

Security impact: stricter only; no authentication policy changed.

**D-050 · Deploys are manual and owner-approved; verification and deployment are separate.**
CI (`verify`, `docker`) never deploys. `deploy.yml` runs only on manual dispatch:

1. A preflight checks the confirmation phrase, that the SHA is `main`'s head, and that
   `verify` and `docker` are green for that SHA.
2. The owner approves the protected `production` environment.
3. An encrypted pre-migration backup is taken.
4. The Render deploy hook is called (auto-deploy is off in `render.yaml`).
5. The workflow waits for readiness on the new release, then runs the read-only smoke test.

Migrations run in Render's pre-deploy step with `MIGRATE_DATABASE_URL` (direct). Nothing is
connected until the owner creates the accounts, the environment and its secrets.

**D-051 · Hosting recommendation: Render web service with Neon Launch.** It is the only compared
option with 7-day PITR under $30/month, at an estimated $14–28/month
(DEPLOYMENT_ARCHITECTURE.md). Render Postgres on Hobby has a 3-day PITR window. Fly Managed
Postgres starts at $38/month. Not purchased.

**D-052 · Off-site backups are verified and encrypted before they're kept.** `backup.yml`
restores every backup into a disposable database, verifies it against the backup's own row
counts and per-table checksums (`db:verify --backup`), then encrypts it with the owner's `age`
public key and keeps it for 30 days. The private key never enters GitHub. Provider PITR stays
the primary recovery path.

## 2026-11-11 — Password reset security review

**D-047 · Reset links are re-checked when used, and off in production until approved.** The
review found that the D-045 policy was only checked when a link was created. A moderator's link
for a learner stayed usable after that learner was promoted to staff, and links outlived a
suspended or demoted issuer. Now the atomic use (and the page's check) share one SQL condition:
the account is active, the issuer is still an active moderator, and the issuer is a Super Admin
if the account holds a staff role today. Granting a staff role or suspending the account also
discards unused links, in the same transaction. The reset page removes the token from the
address bar once it has loaded. `PASSWORD_RESET_LINKS` defaults to off in production
(`on` enables it, `off` disables it anywhere), so a deploy of `main` can't start real-user
recovery before the owner approves the procedure in SECURITY.md. Accepted limitation: whoever
creates a link could use it. Without email, only the audit trail and the "signed out
everywhere" effect reveal that.

## 2026-11-11 — Integration audit (M6–M9)

**D-046 · The CSP keeps `'unsafe-inline'` scripts for the beta, and lint enforces the
mitigation.** A nonce-based policy needs every page rendered per request (Next.js reads the
nonce from the request), which removes static rendering and changes what the service worker
caches for offline use. That is a performance and offline-behaviour change that needs its own
measured release, not an audit fix. Instead, ESLint now fails on `dangerouslySetInnerHTML`,
on `innerHTML`/`outerHTML` assignments and on creating `script` elements, so the claim "the app
never injects HTML or scripts" is checked on every commit. Plan for later: nonce in `proxy.ts`,
`'strict-dynamic'`, then measure page timings and offline flows before enabling it.

**D-045 · Password recovery without email: staff-issued reset links.** A moderator (a Super
Admin for staff accounts) creates a single-use link that expires after 24 hours. Only its
SHA-256 hash is stored, it is consumed by a guarded `UPDATE` in the reset transaction (safe
under concurrency), a new link discards older ones, and using it signs out every session.
Creation and use are both audited. The identity check is a draft for the owner to approve
(SECURITY.md): send the link only to the account's own email address. When an email provider
is configured, the same tokens can be emailed directly; email verification still needs one.

**D-044 · Tested-out characters are confirmed by writing, not given a schedule.** Placement
only checks recognition (meaning), so it can't create mastery or a spaced-repetition schedule.
The new characters of tested-out lessons now appear in Review as "placement checks", due now,
after any scheduled reviews and in curriculum order. Writing one creates its schedule through
the normal replay of attempts, which removes it from the list. Nothing writes `ReviewSchedule`
or `CharacterMastery` directly. Home's count, Review and the review session use the same rules,
including curriculum visibility (`LEARNER_REVIEWABLE_CHARACTER`).

## 2026-11-11 — M9 production readiness

**D-043 · Structured logs carry no personal data.** Route handlers log method, path (no
query), status and duration only. Values that look like emails, tokens or URL credentials are
masked, and fields named like credentials are dropped. Errors keep going through
`monitoring/report.ts` (stdout plus optional Sentry/GlitchTip).

**D-042 · Migrations are expand, then contract, and checked in CI.** `db:check-migrations`
refuses destructive or rollout-breaking SQL unless the migration carries
`-- migration-safety: allow <rule> <reason>`. It also refuses edits to migrations already on
the base branch. The foreign-key graph stays acyclic, because the backup and restore tools
insert tables in dependency order. This is why `BetaInvite.createdById` is a plain column
(the follow-up migration `beta_invites_acyclic` dropped the constraint; the earlier migration
was already applied and is not edited).

**D-041 · The beta is invite-only by default.** `REGISTRATION_MODE` defaults to `invite` in
production and `open` elsewhere. Invite codes are 50-bit random codes and only their SHA-256
hash is stored. A code is redeemed by a guarded `UPDATE` inside the registration transaction,
so it can't be over-used under concurrency, and a failed sign-up doesn't consume it. Only
Super Admins (`invites:manage`) create and revoke invites, and each change is audited.

## 2026-11-11 — M6 and M7

**D-040 · Placement: 3 questions per unit and a 24-hour retake cooldown.** This cuts the chance
of guessing a unit from 1/16 to 1/64 and stops repeated guessing. Testing out only opens
lessons; it never creates mastery or review history.

**D-039 · Levels are sequential.** A level's first lesson unlocks when the last
learner-visible lesson of the closest lower level is COMPLETED or TESTED_OUT. The first level
is always open. Lessons with progress stay open.

**D-038 · Reviewed shared content is protected.** Characters and words are shared between
curricula. An import may change a record's reading or gloss only if its verification level is
at least the record's (`curriculum/provenance.ts`). Otherwise the existing values are kept and
reported (`protectedKept`). Every import change writes a ContentRevision with the old values.
The import preview shows the same decisions before anything is written.

**D-037 · A curriculum is the unit of release (M6).** Learners see a lesson only if both the
lesson and its curriculum are PUBLISHED (`curriculum/visibility.ts`). This applies everywhere,
including direct links, downloads, attempts and reviews. Admins publish, unpublish or archive
a curriculum with a revision and an audit entry. Publishing needs at least one published
lesson. Withdrawing a curriculum never deletes learner history.

## 2026-11-10 — M5 release integration

**D-036 · Logical backup tool in addition to provider PITR.** `db:backup`, `db:restore` and
`db:verify` use `pg` from Node (no `pg_dump`), stream gzip NDJSON, restore into an empty
migrated database in foreign-key order with constraints enforced, and verify by per-table
content checksums, explicit foreign-key re-checks and app-level reads. Dates are copied as
raw text (node-postgres would otherwise shift timestamps without time zone into local time).
CI runs the drill on every push.

**D-035 · Beta terms are required at sign-up, enforced on the server.** The action rejects
sign-ups without acceptance. Existing accounts see an in-app prompt. Acceptance stores
`termsVersion` and is audited. The documents are drafts pending legal review (LEGAL_REVIEW.md).

**D-034 · Feedback stores the browser family, not the user agent; contact is opt-in.** This
minimises personal data. Staff see a reporter's email only if they opted in. Query strings are
stripped from page paths.

**D-033 · Recall and technique are separate.** See HANDWRITING.md "Mastery policy". A wrong
character never advances anything. Order or direction faults still count as remembering
(the learner did recall the character), but earn capped XP (5), shorten the next interval and
block MASTERED until two consecutive clean recalls. This replaces the M4 behaviour where a
GOOD with a technique fault counted fully. No engine thresholds changed.

## 2026-11-10 — M4 beta readiness

**D-032 · Admin gate in `proxy.ts`.** Next 16 runs `proxy.ts` on Node.js, so it can check the
session and the user's roles in the database before any admin page or metadata renders.
Non-staff get a bare 404, which closes the title leak from M1. Pages and actions still check
their own permissions (defence in depth).

**D-031 · No SDK for error reporting.** Errors are written as JSON lines and, when
`SENTRY_DSN` is set, posted to the Sentry envelope API with `fetch`. This avoids a large
dependency and its build integration, works with self-hosted GlitchTip, and keeps us in
control of what is sent (no user ids; secrets redacted).

**D-030 · Rate limits in PostgreSQL, not Redis.** The beta already has PostgreSQL. One atomic
upsert per check is cheap at beta traffic and needs no new service or account. Swap the store
if traffic grows.

**D-029 · Handwriting acceptance metrics separate structural from technique errors.** The
synthetic baseline showed that a single false-acceptance figure (42 %) mostly reflects the
design choice that direction, order and proportion faults are capped at Good. The headline
measures are false rejection, structural false acceptance (wrong character, missing or extra
stroke: 0 %) and technique errors accepted (85 %, by design). Whether technique errors should
block a recall is left to real-data evidence. **No thresholds were changed in M4.**

**D-028 · Curriculum editing goes through the importer's lesson builder.** Admins edit a
lesson's ordered word list; `buildLessonContent` (shared with `content:import`) regenerates
characters and exercises with the same rules. Hand-written exercises (`custom:` keys) survive
rebuilds. A word's written form and pinyin are immutable because exercises are keyed on them,
so create a new word instead. Every edit bumps `contentVersion` where learners see the change,
so offline downloads show "Update offline copy".

**D-027 · Imports never publish.** Lessons created by the admin import arrive as drafts, to be
previewed (`/admin/lessons/:id/preview`, nothing saved) and published separately. The CLI
seed keeps publishing the starter curriculum.

**D-026 · Offline data is bound to an account, and queued results survive sign-out.** Downloads
are deleted at sign-out or account switch. Unsynced results stay tagged with their owner,
because deleting them would lose real practice. They are never shown to or uploaded by
another account. Offline at sign-out, the learner chooses keep or delete.

## 2026-11-10 — M3 progress and offline

**D-025 · Offline means "downloaded lessons", not the whole app.** The service worker caches
only the static `/offline` pages and hashed build assets. Signed-in HTML is never cached, so a
shared device doesn't keep someone's pages. Without a connection, any navigation shows the
offline page, which lists the lessons downloaded on this device. Queued events and packages are
tagged with the user id, and only the owner's events are uploaded. The service worker is
registered in production builds only, so dev never serves stale code.

**D-024 · Offline answers are checked twice.** The browser grades offline handwriting with the
same engine for instant feedback. On sync the server re-evaluates the raw strokes, and only its
result counts for XP and mastery. A lesson finished offline is queued as a `lesson.complete`
event. The server then attaches that run's session-less attempts to a new session and applies
the normal completion rules, including locks and the skip ratio.

**D-023 · Per-learner advisory lock for progress writes.** Every attempt and lesson completion
runs in one transaction that first takes `pg_advisory_xact_lock(hashtext(userId))`. That
serialises read-modify-write work (XP caps, daily totals, streaks, achievements) per learner
without blocking anyone else. XP rows also have unique idempotency keys (`attempt:<id>`,
`lesson:<user>:<lesson>`, `goal:<user>:<day>`, `achievement:<user>:<key>`).

**D-022 · Mastery and review schedules are replayed from history.** `AttemptCharacterResult`
stores one row per character per attempt. A word attempt therefore credits each character with
its own band. After every attempt, that character's whole history is replayed in `occurredAt`
order (`features/progress/mastery.ts`), so offline attempts that arrive late or out of order
give the same result as if they had arrived on time. `npm run progress:rebuild` recomputes
everything. The migration backfilled single-character attempts made before M3. Word attempts
from M2 have no per-character rows.

**D-021 · XP rules (server only).** Excellent 10, Good 8, Needs improvement 4, Try again 1,
skip 0. Guided (traced or hinted) practice earns half, rounded up. Only the first 3 attempts at
the same exercise per local day earn XP. Exercise XP is capped at 300 per day. A lesson's first
completion earns 20, and replays earn nothing. The daily goal earns a one-off 10 bonus, and
achievements earn their listed reward once. Days, streaks and goals use the learner's own time
zone. Streaks are recomputed from `DailyActivity` rows, so offline days count where they
happened.

**D-020 · Spaced-repetition model.** A simplified SM-2. Only independent recall moves the
schedule: intervals of 1 day, then 3 days, then the previous interval times the ease (1.3–3.0),
up to 365 days. A success counts only when the review is due (up to 15 % of the interval early)
or while the character is still new, so writing it ten times in one sitting doesn't inflate
intervals. A failure (Needs improvement / Try again) halves the repetition count, lowers ease
and brings the review back in 10 minutes. Guided practice never advances the schedule. A
character first seen only in guided practice is due 4 hours later. Levels: LEARNING; FAMILIAR
after 2 spaced successful recalls; MASTERED after 4, provided the latest independent attempt
succeeded. These numbers are initial choices and should be tuned with real usage data.

## 2026-11-10 — M2 learning and handwriting

**D-019 · A lesson completes only with real engagement.** Skip stays available (some learners
can't draw), but completion needs an attempt for every exercise and non-skipped attempts on at
least half of them (`MIN_ENGAGED_RATIO`). Otherwise a lesson could be "completed" by tapping
Skip repeatedly.

**D-018 · Placement tests out units, never single lessons, and only consecutively from the
start.** Two recognition questions per unit; every question in a unit must be correct. Gaps in
the path would confuse progression. The declared HSK level is stored but never used to skip
content.

**D-017 · Placement questions are derived from the assessment id.** The question plan is
regenerated from a seeded PRNG at grading time, so no answers reach the client and no extra
table is needed.

**D-016 · Our own SVG stroke-order player; Hanzi Writer for the guided quiz.** Hanzi Writer's
animation API doesn't support "show strokes 1..n and step back". The player renders the same
Make Me a Hanzi data and reveals each stroke by drawing its median through the stroke's
outline clip (the same technique Hanzi Writer uses). The guided quiz uses Hanzi Writer
unchanged.

**D-015 · Identity is verified against the level's characters, not recognised globally.**
Nearest-neighbour matching against the HSK level's character set (102 now) is reliable and
explainable, and its scope is stated in the UI ("compared with 102 HSK 1 characters"). A
model-based recogniser can replace this step later.

**D-014 · Evidence-based band caps on top of weighted scores.** The spec's weights
(35/25/15/25) let a recognised character with a badly drawn stroke still score about 92.
Caps, such as "a flagged stroke means at most Good", make bands match the feedback shown.
Weights stay configurable per exercise.

**D-013 · Same evaluator on client and server.** Pure TypeScript with no DOM or Node APIs. The
browser gives instant (and later offline) feedback; the server recomputes from raw strokes and
is authoritative.

**D-012 · Using a hint downgrades an attempt to GUIDED.** A hint shows the pinyin or meaning,
then the character, so the attempt is no longer independent recall.

## 2026-11-10 — M0/M1 foundation

**D-011 · Integration tests don't wipe the database.** Prisma blocks `migrate reset` when an AI
agent runs it unless the user explicitly consents. Integration tests instead run
`migrate deploy` (non-destructive) and isolate themselves with unique per-run identifiers. The
test database grows slowly; drop and recreate it by hand when needed.

**D-010 · No Dockerfile yet.** Docker isn't available on the development machine, so a
Dockerfile couldn't be tested, and Vercel doesn't need one. CI uses a Postgres service
container. If a self-hosted target is chosen, add one in M4.

**D-009 · Local PostgreSQL via `embedded-postgres`.** There is no Docker or system Postgres on
the dev machine. `npm run db:local` runs real PostgreSQL 18 binaries from npm, so dev matches
production behaviour (unlike SQLite or PGlite). The cluster must be created with
`--encoding=UTF8`; the Windows default, WIN1252, can't store Hanzi.

**D-008 · Exercises are generated at import time.** The importer creates exercises from lesson
words using stable keys (`word:你好:nǐ hǎo:pinyin-to-hanzi`). Exercises are database rows, never
hardcoded in the frontend, and re-imports update them in place.

**D-007 · Characters and words are global; exercises are per curriculum version.** A character's
identity doesn't change between HSK versions, but lessons and exercises do. This keeps mastery
history valid across curriculum upgrades.

**D-006 · The starter curriculum is labelled PROVISIONAL.** The word selection follows the
public HSK 2.0 Level 1 list, but glosses and pinyin were written by HanziQuest and haven't been
reviewed by a teacher. The UI shows a "Provisional content" badge until verification is set to
VERIFIED.

**D-005 · JWT sessions, but roles are checked against the database on every request.**
Credentials sign-in requires the JWT strategy in Auth.js. Putting roles in the token would let
revoked roles survive until the token expires, so the token carries only the user id.

**D-004 · Unauthorized admin pages return 404, not 403.** This avoids confirming to learners
which admin URLs exist. Server actions return 401/403 because they are called by our own UI.

**D-003 · Version pins.** Next 16.4.6, React 19.3.1, Prisma 7.10.1 (8.0 is RC only), Auth.js
`next-auth@5.0.0-beta.32` (v5 is the only line supporting the App Router well, and it officially
supports Next 16), Tailwind 4.3, Zod 4.6. TypeScript is pinned to 5.9.3 rather than the new
native TypeScript 7, so editor and ESLint tooling stay compatible. ESLint stays on 9.x because
`eslint-config-next` plugins aren't verified on 10 yet.

**D-002 · shadcn-style primitives written in the repo.** We use the same pattern as shadcn/ui
(Radix + `cva` + `tailwind-merge`, in `src/components/ui`) without the CLI, which needs network
prompts and would scaffold unused components. More components can be added the same way.

**D-001 · Logo usage.** The `_wBG` variants are the complete artwork (the plain variants have
transparent cut-outs). The Emerald `_wBG` file is the primary logo, copied unchanged to
`public/branding`. See `docs/BRANDING.md`.
