# Offline learning and synchronisation

HanziQuest works offline **for lessons and a review round the learner has downloaded**.
Everything else needs a connection (see "What works offline" below).

## What works offline (2026-12-07, D-108)

| Activity                                                       | Offline | Why                                                                                             |
| -------------------------------------------------------------- | ------- | ----------------------------------------------------------------------------------------------- |
| A downloaded lesson                                            | Yes     | Graded on the device for feedback; queued attempts are graded again by the server on sync.      |
| A downloaded review round (D-104)                              | Yes     | The session was started online, so D-085 can bound its times.                                   |
| Continuing a lesson or round after a reload or browser restart | Yes     | The device saves the run's place (`runs`, D-108).                                               |
| Removing downloads, seeing storage use, sync status            | Yes     | Local only.                                                                                     |
| Searching and looking up characters of downloaded lessons      | Yes     | `/offline/characters` reads the device's library (D-109).                                       |
| Unfinished writing after a reload or browser restart           | Yes     | Saved after every stroke in `drafts` (D-110), online and offline.                               |
| Starting a new review round                                    | No      | The server chooses what is due and starts the session; a device-made session would break D-085. |
| Practice checks                                                | No      | The server chooses and marks the questions (D-097); answers never reach the device first.       |
| Pronunciation, the full character library, word lists          | No      | These pages aren't cached (signed-in HTML is never cached on shared devices).                   |
| XP, mastery, schedules, lesson unlocks                         | No      | They change only when the server processes synced attempts.                                     |

The offline page shows this list, so it never claims more than this.

## Pieces

| Piece                  | Where                                                | Role                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ---------------------- | ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Service worker         | `public/sw.js`                                       | Precaches `/offline`, `/offline/practice` and the build assets they reference. Hashed assets are cache-first. Navigations are network-first, falling back to `/offline`. Never caches `/api/*` or signed-in HTML.                                                                                                                                                                                                                                                                                  |
| Local database (Dexie) | `src/features/offline/client/db.ts`                  | IndexedDB `hanziquest` (version 6): `packages` (downloaded lessons), `reviewPacks` (one review round per account), `candidateSets` (handwriting candidate sets shared by downloads, D-113), `runs` (the place in a run in progress, offline or an online lesson), `library` (one entry per account and character of downloaded lessons), `drafts` (unfinished writing, D-110), `outbox` (attempts being sent and queued events), `meta` (device id, active account, last sync and why it stopped). |
| Version check          | `POST /api/lessons/versions`                         | When online, the offline page asks which downloads changed or were withdrawn (visible lessons only; others are null).                                                                                                                                                                                                                                                                                                                                                                              |
| Lesson download        | `POST /api/lessons/:id/download`                     | Returns the practice payload and the lesson's characters (library, D-109) for an unlocked lesson and records the device's content version. The device names the candidate sets it holds; the level's set is sent only if it isn't one of them (D-113).                                                                                                                                                                                                                                             |
| Outbox and sync client | `src/features/offline/client/sync.ts`                | Uploads queued events in order, in batches (25, shrinking on 413). Runs on app start, on reconnect, and every 60 s while anything is waiting.                                                                                                                                                                                                                                                                                                                                                      |
| Sync API               | `POST /api/sync`, `features/offline/sync-service.ts` | Applies events idempotently (event id = attempt `clientEventId`), with the same validation and server-side evaluation as online submissions.                                                                                                                                                                                                                                                                                                                                                       |
| Account isolation      | `src/features/offline/client/account.ts`             | See below.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |

## Flow

1. Online: the learner taps **Download for offline** on a lesson page. The package (exercises
   and stroke data) is stored with the learner's user id; it names the level's candidate set
   for local grading, which is stored once per account and shared (D-113).
2. Offline: any navigation shows `/offline`, which lists the active account's downloads. In
   `/offline/practice?lesson=…`, answers are graded on the device straight away and each
   attempt goes into the outbox.
3. Finishing the lesson queues a `lesson.complete` event that carries the run's attempt ids.
4. Back online: the outbox is uploaded. The server re-evaluates every drawing, awards XP once
   per attempt (idempotency keys), replays mastery and review schedules in time order, and
   completes the lesson if the normal rules (locks, skip ratio) allow it.

## Guarantees

- **No duplicate XP.** Every event id is stored in `SyncEvent`. Re-uploading a batch, for
  example after a lost response, returns `duplicate` with no side effects. XP rows carry unique
  idempotency keys.
- **Interrupted syncs resume.** Events that hit an unexpected server error stay `RECEIVED` and
  are reprocessed on the next upload. Events rejected for a reason (invalid, too old, lesson
  locked) are marked rejected and never retried.
- **Server authority.** Client grades are only for instant feedback. XP, mastery and lesson
  completion come from the server.
- **Order independence.** Mastery and review state are replayed from the full attempt history
  sorted by `occurredAt`, so late-arriving offline attempts land in the right place.
- **Offline time is validated (D-085, M18).** A synced attempt keeps its device time only if it
  isn't earlier than the session's start (when it names a session) or the device's first
  download of the lesson (`DownloadedContentVersion.firstDownloadedAt`, which re-downloads
  never move), minus 5 minutes. Earlier attempts are rejected, not retried. Future times are
  clamped to now. With neither record, for example a network failure before the lesson session
  started, the attempt is kept at the server's time. Offline attempts at content not yet
  reached are previews and earn nothing. Inside the window, the device clock is still
  trusted: this bounds how far back an attempt can claim to be. It doesn't prove when it
  happened.

## Account isolation on shared devices

| Situation                                | What happens                                                                                                                                                                                                                                                                                        |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Learner signs out (Profile → Log out)    | Pending results are uploaded first (up to 4 s). Then the account's downloads and rejected events are deleted, and the "active account" marker is cleared. If offline with unsynced results, the learner chooses to keep them (they sync at the owner's next sign-in on this device) or delete them. |
| A different account signs in             | The previous account's downloads are deleted. Its queued results stay tagged with the owner's id. They are never shown to, counted for, or uploaded by the new account.                                                                                                                             |
| Offline page with nobody signed in       | Shows "Not signed in". Downloads are only listed for the active account.                                                                                                                                                                                                                            |
| Session expired while results are queued | Uploads get 401 and nothing is dropped. They go up after the next sign-in.                                                                                                                                                                                                                          |
| Server-side                              | `/api/sync` uses the session's user only. Another user's event ids are rejected. Attempts referencing another user's session are refused.                                                                                                                                                           |

These scenarios run in a real browser in `tests/e2e/offline-accounts.spec.ts`: sign-out
clearing, account switching, a blocked sync endpoint and resumption after the owner returns,
with XP counted once.

## Character library (D-109)

`/offline/characters` lists the characters of the lessons downloaded on this device, for the
active account only. Search covers the simplified or traditional character, pinyin (with or
without tones; ü is typed as v) and meaning. A character's page shows:

- its pinyin, other readings, meaning, stroke count and traditional form, as recorded (or
  "No traditional form recorded");
- the Provisional badge unless the record is verified;
- tone shapes;
- stroke order, read from a downloaded package;
- its words in the downloaded lessons;
- the lessons it comes from, marked when online if one is out of date or withdrawn.

It also says what needs a connection.

- **Storage.** One entry per account and character, holding the record's facts and, per
  downloaded lesson that needs it, that lesson's words. Stroke data stays in the packages and
  isn't copied.
- **Downloads and removals.** A download adds the lesson to each of its characters and drops it
  from characters it no longer has. A removal drops the lesson, and an entry goes only when no
  downloaded lesson needs it. Both run in the same IndexedDB transaction as the package change.
- **Older packages.** Packages downloaded before D-109 have no characters. The library page
  says so, and the lesson page offers "Update offline copy".
- **Sizes (dev database, 16 HSK 1 lessons, 2026-12-07).** A lesson package is 115–131 KB. Of
  that, about 105 KB is the level's candidate set for on-device grading, the same in every
  lesson of a level. Stroke data is 4–17 KB and the library part is 0.4–1 KB per lesson.
  Downloading all 16 stored about 2 MB, of which about 1.7 MB was repeated candidate sets.
  Since D-113 they are stored once per level (see "Shared candidate sets" below); the library
  adds about 12 KB in all.

## Shared candidate sets (D-113)

Every practice payload has a **candidate set**: the stroke medians of every character the level
teaches, used to check which character was written. Every lesson of a level has the same one,
and it was most of each download. It is now stored once per account and set, and packages name
it by id.

- **Ids are content addresses** (`features/offline/candidate-sets.ts`): a 106-bit hash of the
  set sorted by character, plus its size. The server and the device compute the same id, so the
  lessons of a level and a review round of that level share one set. A changed set (a character
  added to the level) has a new id.
- **Downloads** send the ids the device holds (`candidateSets`, at most 50). The server replaces
  the payload's `candidates` with `candidateSet: <id>` and sends the set beside it only when the
  device doesn't hold it. A request without the field (an older page still open) gets the old
  format, and the device also accepts inline candidates from an older server.
- **Storage** (`candidateSets`, Dexie version 6, `client/candidate-sets.ts`): a download stores
  its set (or checks the one it names is still here) and its package in **one transaction**.
  Every download, update and removal then removes the account's sets no download names, in the
  same transaction. A package never names a missing set, and an unused set is never kept. If
  another tab removed the held set between the request and the store, the download asks again
  without it.
- **Integrity:** a set whose content doesn't match its id, or that differs from the one the
  payload names, is refused. If a set is ever missing anyway, practice still runs but compares
  only with the expected characters; the server grades every attempt again on sync.
- **Migration** (`compactDownloads`, run when the account is adopted on any page with the sync
  manager): packages and a review round stored with inline candidates are moved into sets, one
  download per transaction. Each transaction re-reads the download and leaves it alone if it was
  replaced or removed meanwhile. An interrupted migration (reload, browser restart, a second
  tab) continues on the next visit, and running it again changes nothing. Queued results, runs
  and unfinished writing are in other tables and aren't touched. Until it runs, inline packages
  keep working.
- **Kept per package:** exercises and stroke data. Stroke data repeats only for characters that
  appear in more than one lesson (12 KB of 196 KB for all of HSK 1), and the library and the
  stroke-order player read it from packages (D-109).
- Sets belong to the account, like the other downloads: deleted on sign-out and on account
  switch.

### Measured (2026-12-07, all 16 HSK 1 lessons, local build, Chromium)

| What                                           | Before (inline) | After (D-113)       | Change   |
| ---------------------------------------------- | --------------- | ------------------- | -------- |
| Download responses, all 16 lessons             | 1,997,364 B     | 385,414 B           | −81%     |
| First lesson download (sends the set)          | 119,970 B       | 120,085 B           | +0.1%    |
| Each further lesson of the level               | 115–132 KB      | 8–24 KB             |          |
| Stored packages                                | 1,971,874 B     | 252,338 B           |          |
| Stored candidate sets                          | none            | 107,718 B (one set) |          |
| Packages + sets                                | 1,971,874 B     | 360,056 B           | −82%     |
| Browser storage estimate (whole origin)        | 7.71 MB         | 7.04 MB             | −0.67 MB |
| Downloading all 16 lessons (incl. navigation)  |                 | 7.5 s               |          |
| Migrating 16 inline packages (incl. page load) |                 | ≈2.0 s              |          |

Byte counts are JSON text (UTF-8). "Before" responses were computed from the same database with
the old response shape (`.local/scripts/offline-size.ts`); "after" responses and all stored sizes
were measured in the browser. The storage estimate includes the service worker caches and
isn't compacted at once, so it moves less than the data does.

## Unfinished writing and attempts in flight (D-110)

| State                        | Where                      | What it means                                                            |
| ---------------------------- | -------------------------- | ------------------------------------------------------------------------ |
| Unfinished                   | `drafts`                   | Strokes drawn but not checked. Never graded, queued, synced or rewarded. |
| Submitted, request in flight | `outbox`, status `sending` | Checked; the request is on its way.                                      |
| Awaiting sync                | `outbox`, status `pending` | Offline, server error or expired sign-in. Uploaded later.                |
| Confirmed                    | removed from `outbox`      | The server stored, graded and rewarded it.                               |

- **Drafts.** Saved after every finished stroke (and on Undo, Clear, hint and character
  changes), one per account and practice context: `lesson:<id>` (online), `offline-lesson:<id>`,
  `review:<sessionId>` (a downloaded round). On return, a draft is restored only for the same
  exercise, characters and content version, and when it is under 30 days old. Every point is
  checked (`features/offline/drafts.ts`), and a draft that doesn't fit is deleted. Restored
  strokes keep their times; new strokes continue after them. Checking or skipping the exercise
  deletes the draft.
- **Write-ahead.** An online attempt is stored as `sending` before its request. The tab deletes
  it when the server answers, or makes it `pending` on a network failure, a 5xx or 429, or a 401. Other refusals (invalid, locked) delete it and show "Retry". One left `sending` for 45
  seconds (the tab closed or crashed mid-request) is queued by the sync manager and uploaded
  through `/api/sync`.
- **No double counting.** Every copy carries the same `clientEventId`. The server stores an
  attempt once, returns the stored one for concurrent duplicates and keys XP by attempt, so a
  second delivery changes nothing. The client status only avoids needless uploads.
- **Online lessons continue their session.** The place of an online lesson is kept in `runs`
  (kind `lesson-online`) with its session id. On return, the session is continued if it is
  still open, the learner's and for the same lesson; otherwise the lesson starts over with a
  new session, because completion needs every exercise in one session.

## Runs in progress (D-108)

After each answer, the offline lesson and review pages save the run's place: the device's
result per exercise and the queued attempt ids. A reload, a browser restart or a lost tab
continues at the first exercise without a result. The attempts themselves are already in the
outbox, so nothing is queued twice and a review character isn't written twice. The lesson
completion still names every attempt of the run, including those from before the reload.

- A drawing in progress is kept separately (`drafts`, D-110).
- A lesson run is discarded when the downloaded content version changes.
- A run is deleted with its download, on sign-out and when another account becomes active. It
  holds no learner work: the attempts are in the outbox.

## Sync states (D-108)

The offline page and the status pill tell apart:

- **Offline:** saved on this device.
- **Sign-in expired (401/403):** results stay saved, with a link to sign in again.
- **Server problem (429/5xx):** results stay saved and are retried every minute and on "Sync now".
- **Refused:** the server checked the item and won't accept it. It can be removed.

"Last synced" is shown only after the server confirmed an upload.

## Limits

- Offline practice covers downloaded lessons and one downloaded review round per account. A
  round is fixed when downloaded; a new round needs a connection.
- A finished run shows its summary only after the device has cleared it (D-112): a used-up
  review round is removed before the learner can leave, so it can't be written twice. If the
  clean-up hangs, the summary appears after 5 seconds anyway.
- Storage: browsers may clear site data under storage pressure unless persistent storage is
  granted. The offline page shows usage and offers to ask for it; unsynced results are only as
  safe as the browser's storage until they sync.
- Size: a lesson package is shown with its approximate size (JSON bytes); no hard quota is
  enforced by the app.
- Queued results are stroke coordinates, not personal text. They aren't encrypted at rest;
  anyone with access to the browser profile could read them with developer tools. Deleting
  the account on the server doesn't clear another device's queue; that happens at that
  device's next sign-out.
- The service worker is only registered in production builds.
- Unfinished writing (D-110): guided tracing restarts its character after a reload, and a stroke
  whose finger or pen is still down isn't saved. Two tabs on the same lesson share one draft
  (the last write wins). Online review rounds, weak-character practice and single-character
  practice don't keep drafts. Drafts are stored unencrypted like queued results, and are deleted
  on sign-out, on account switch and with their download. Where IndexedDB is blocked or full,
  practice works and the page says unfinished writing isn't kept.
