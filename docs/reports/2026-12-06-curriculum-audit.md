# Curriculum audit (2026-12-06)

Scope: `content/hsk1-starter.json` (the only content file) and the code that turns it into
exercises, placement questions and practice checks. Checked with `npm run content:validate`,
`npm run content:report` and scripts over the file. No Chinese content was added or changed.

## What the repository has

- One curriculum: **HSK 1 Starter**. It has 6 units, 16 lessons, 81 words and 102 characters.
- Everything is `PROVISIONAL`: the curriculum, all 102 characters and all 81 words.
- No word has an example sentence or audio. No word cites a source id.
- There is **no HSK 2 or HSK 3 content**. "HSK 1–3" isn't in the repository.

## Findings

| #   | Area                       | Finding                                                                                                                                                                                                               | Action                                                                                                                                                     |
| --- | -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Ambiguous questions        | 他 and 她 are both `tā`, in the same lesson. "Write it in characters: tā" showed only the pinyin. The meaning was behind a hint that makes the attempt guided practice. Writing the other character was graded wrong. | **Fixed (D-105).** The importer adds the meaning to a pinyin prompt that another word shares, and the pinyin to a meaning prompt that another word shares. |
| 2   | Ambiguous questions        | Placement options could repeat a meaning. Only the answer's exact meaning was excluded, so 朋 and 友 ("friend") could both be distractors.                                                                            | **Fixed (D-105).** No two options share a meaning (case and spacing ignored). Plans without such a repeat are unchanged; a test proves it.                 |
| 3   | Ambiguous questions        | Practice checks already exclude options whose displayed text repeats.                                                                                                                                                 | None needed.                                                                                                                                               |
| 4   | Duplicate records          | No word appears in two lessons. No two words share a meaning. One pinyin is shared by two words (finding 1).                                                                                                          | None needed.                                                                                                                                               |
| 5   | Same meaning on characters | 朋 and 友 share the character meaning "friend". The validator already warns about this.                                                                                                                               | **Human review:** a teacher decides whether to add a distinguishing note. Not invented here.                                                               |
| 6   | Lesson size                | Two lessons introduce 9 new characters; the suggested maximum is 8 (validator warning).                                                                                                                               | **Human review:** the owner or a teacher decides whether to split them.                                                                                    |
| 7   | Stroke-order references    | Validation passed. Every taught character has stroke data and its stroke count matches.                                                                                                                               | None needed.                                                                                                                                               |
| 8   | Pinyin and tones           | Every word's syllable count matches its characters. Readings are checked against the character readings (`checkWordReadings`). No errors.                                                                             | None needed.                                                                                                                                               |
| 9   | Look-alike characters      | 7 advisory pairs are accepted by synthetic ink (for example 入 for 八). The grading engine is diagnostic only (D-066 to D-069).                                                                                       | No change. Thresholds move only with real-sample evidence.                                                                                                 |
| 10  | Missing vocabulary         | 81 words is fewer than any official HSK 1 list. Adding words needs a registered source, and an HSK tag needs owner approval (D-060).                                                                                  | **Owner decision:** which list, and which source.                                                                                                          |
| 11  | Verification               | Nothing is `VERIFIED`. Learners see the "Provisional content" notice.                                                                                                                                                 | **Human review** through the existing queue.                                                                                                               |

## The review queue

Human review already has a queue: `/admin/review` (role `CONTENT_REVIEWER`,
`features/curriculum/review.ts`, D-070 to D-075).

- Approvals are bound to a content fingerprint.
- VERIFIED needs a second, different reviewer.
- Edits never set verification.

This audit adds no second queue. Findings 5, 6, 10 and 11 go to that queue or to the owner.

## Applying the fix to an existing database

Prompts are regenerated by `buildLessonContent`. Re-import the content (`npm run content:preview`,
then `npm run content:import`) or save the lesson's word list in the admin. Until then, existing
databases keep the old prompts.
