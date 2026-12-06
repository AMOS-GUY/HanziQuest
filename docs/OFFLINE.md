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
| Starting a new review round                                    | No      | The server chooses what is due and starts the session; a device-made session would break D-085. |
| Practice checks                                                | No      | The server chooses and marks the questions (D-097); answers never reach the device first.       |
| Pronunciation, character library, word lists                   | No      | These pages aren't cached (signed-in HTML is never cached on shared devices).                   |
| XP, mastery, schedules, lesson unlocks                         | No      | They change only when the server processes synced attempts.                                     |

The offline page shows this list, so it never claims more than this.

## Pieces

| Piece                  | Where                                                | Role                                                                                                                                                                                                                                                    |
| ---------------------- | ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Service worker         | `public/sw.js`                                       | Precaches `/offline`, `/offline/practice` and the build assets they reference. Hashed assets are cache-first. Navigations are network-first, falling back to `/offline`. Never caches `/api/*` or signed-in HTML.                                       |
| Local database (Dexie) | `src/features/offline/client/db.ts`                  | IndexedDB `hanziquest` (version 3): `packages` (downloaded lessons), `reviewPacks` (one review round per account), `runs` (the place in a run in progress), `outbox` (queued events), `meta` (device id, active account, last sync and why it stopped). |
| Version check          | `POST /api/lessons/versions`                         | When online, the offline page asks which downloads changed or were withdrawn (visible lessons only; others are null).                                                                                                                                   |
| Lesson download        | `POST /api/lessons/:id/download`                     | Returns the practice payload for an unlocked lesson and records the device's content version.                                                                                                                                                           |
| Outbox and sync client | `src/features/offline/client/sync.ts`                | Uploads queued events in order, in batches (25, shrinking on 413). Runs on app start, on reconnect, and every 60 s while anything is waiting.                                                                                                           |
| Sync API               | `POST /api/sync`, `features/offline/sync-service.ts` | Applies events idempotently (event id = attempt `clientEventId`), with the same validation and server-side evaluation as online submissions.                                                                                                            |
| Account isolation      | `src/features/offline/client/account.ts`             | See below.                                                                                                                                                                                                                                              |

## Flow

1. Online: the learner taps **Download for offline** on a lesson page. The package (exercises,
   stroke data and the candidate set for local grading) is stored with the learner's user id.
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

## Runs in progress (D-108)

After each answer, the offline lesson and review pages save the run's place: the device's
result per exercise and the queued attempt ids. A reload, a browser restart or a lost tab
continues at the first exercise without a result. The attempts themselves are already in the
outbox, so nothing is queued twice and a review character isn't written twice. The lesson
completion still names every attempt of the run, including those from before the reload.

- A drawing in progress (not yet checked) is not saved.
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
