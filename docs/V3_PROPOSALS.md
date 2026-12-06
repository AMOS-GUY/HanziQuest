# HanziQuest V3: proposals and content gaps

Written during the V3 sprint (2026-12-05) for work the brief asked for that can't be built
safely without content, evidence or an owner decision. None of this is implemented. Each item
says what is missing and what a first safe step looks like.

## 1. Radicals and components (workstream B): blocked on reviewed data

**Update 2026-12-07:** step 2 (the model) is built, empty and source-gated (D-106,
`docs/CHARACTER_COMPONENTS.md`). The source and the review steps are still open.

**State.**

- `Character.radical` exists, but no imported radical has been reviewed.
- The repository holds no component or decomposition data.
- The stroke data (`hanzi-writer-data`) has no decomposition.
- The brief forbids invented etymologies and unverified imports, so nothing learner-facing was built.

**Proposal.**

1. **Source.** The owner picks a licensed decomposition source, for example the IDS data of the CHISE project or the decomposition field of Make Me a Hanzi (its licence must be checked for app use). Register it in `content/sources.json` as PENDING (D-060).
2. **Model (expand-only).**
   - `Component` (`form`, `name`, `kind`: radical / component / phonetic, `verification`);
   - `CharacterComponent` (`characterId`, `componentId`, `position`, `role`).
   - Modern structure only. Historical origin goes in a separate, nullable `etymology` with its own source id, never inferred.
3. **Import and validation.** Through the existing importer with provenance (`features/curriculum/provenance.ts`):
   - every component must appear in the character's decomposition;
   - no cycles;
   - roles come from a fixed list;
   - reviewed rows are never overwritten.
4. **Review.** Component rows join the content-review fingerprint (v2 → v3), because learners would see them. A second reviewer is needed before VERIFIED (D-075).
5. **UI, only after review:**
   - a decomposition view on the character page;
   - "characters sharing this component";
   - component search in the library (`?component=`, one SQL join next to D-093);
   - a component-based practice round reusing `/practice/weak`'s free mode.

**Owner decisions:** the source and its licence, and who reviews.

## 2. Formal practice exam (workstream D): blocked by D-060

Practice checks (D-097) are deliberately not exams. A mock HSK exam needs four things:

- an approved `OFFICIAL_LIST` source and HSK level tags (D-060);
- item formats that match the official test (listening needs licensed audio);
- a scoring model the owner is willing to publish;
- wording reviewed for claims.

**First step:** the owner approves an official list. The engineering then reuses `PracticeCheck` (server-chosen items, single scoring) with an `examId` and fixed sections.

## 3. Rewards for weekly challenges (workstream E): needs an XP decision

Challenges exist with `CHALLENGE_REWARDS = { active: false, xp: 0 }` (D-095). Activating them needs:

- an owner decision on the amount and a weekly cap;
- a server-side award inside the attempt transaction, under the learner lock (`features/progress/record.ts`), with a unique key per (learner, week, challenge) so it can't be paid twice;
- a check against the anti-farming rules (only counted attempts, server time);
- an audit of the XP source in `XPTransaction.reason`.

## 4. Leaderboards: needs privacy approval

Opt-in only, display name or an alias, weekly XP within a small group, no global ranking of minors. It needs the owner's privacy approval and a decision on age (the age confirmation, D-086 to D-088).

## 5. Reminders: needs an external service

Web push needs VAPID keys and a push service; email needs a provider. Both are new external services (owner approval). A local-only alternative with no service: a calendar file (`.ics`) the learner downloads for their chosen review time.

## 6. Review interval tuning: needs evidence

D-094 changed the order of review rounds, not the intervals. Changing intervals replays every learner's schedule. It needs:

- retention data from the pilot (the measurement module, D-079, `LEARNING_ANALYTICS=on` with owner approval);
- a decision entry, with the pinned measurement findings updated.

## 7. Recorded audio: content gap

Pronunciation (D-096) plays `Vocabulary.audioUrl` recordings when they exist. There are none. Recordings need a licensed source or the owner's own recordings, plus a reviewer for tones. Then the files go under `public/audio` (same-origin, allowed by the CSP) and the URLs into the content files.

## 8. Not done in V3 for time

- **Admin (workstream G):** an editor for components, pronunciation metadata, check questions and quest templates. There is nothing to manage until items 1 and 3 land.
- **Offline (workstream I):** practice checks and Home's plan need the server; offline lessons and sync are unchanged. _Update (D-099):_ the new pages now have a disconnect and reconnect test, and an interrupted check keeps its answers.
- **The word list** still filters in memory (D-093). _Update: done in SQL (D-098)._
