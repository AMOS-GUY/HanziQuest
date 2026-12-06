# Curriculum

## Starter content: `content/hsk1-starter.json`

|                     |                                                        |
| ------------------- | ------------------------------------------------------ |
| Units / lessons     | 6 units, 16 lessons                                    |
| Vocabulary          | 81 items (80 from the HSK 2.0 Level 1 list, plus 你好) |
| Characters          | 102, all with stroke data                              |
| Generated exercises | 366                                                    |
| Verification        | **PROVISIONAL**                                        |

### Sources and licensing

- **Word selection:** the HSK 2.0 Level 1 vocabulary list (150 words, publicly available). Only
  the selection of words comes from it. 你好 is included as a common greeting and labelled as not
  being a separate list entry.
- **Pinyin, English glosses, unit/lesson grouping and exercises:** written by HanziQuest. This is
  **not official HSK course material** and must not be presented as such.
- **Stroke data:** `hanzi-writer-data` 2.0.1, derived from the Make Me a Hanzi project, under the
  Arphic Public License (`node_modules/hanzi-writer-data/ARPHICPL.TXT`). Attribution is shown on
  the Learn page.
- **Audio:** none yet. Listening exercises stay disabled until there is verified, licensed audio.

**Required before calling the content verified:** a qualified Chinese teacher must review every
pinyin reading, tone mark and gloss, in Admin → Review. Content files can't declare a review
status: they must say `PROVISIONAL` (D-074).

### Audit of the starter content (2026-12-07)

Checked against the file and the local database (`npm run content:report`):

| Field                                  | Populated                                              |
| -------------------------------------- | ------------------------------------------------------ |
| Pinyin, meaning (characters and words) | 102 / 102 characters, 81 / 81 words                    |
| Alternative readings                   | 3 characters                                           |
| Part of speech                         | 81 / 81 words                                          |
| Stroke data                            | 102 / 102 characters                                   |
| Traditional forms                      | **0** (characters and words)                           |
| Radicals                               | **0**                                                  |
| Example sentences                      | **0**                                                  |
| Edition (HSK level) tags               | **0**: no approved official list is registered (D-060) |
| Verification                           | all PROVISIONAL                                        |

The database matches the file: 16 published lessons, 81 words, 102 characters, 366 exercises.
There are no duplicate words, no broken word→character links, and no lesson word whose
characters are missing from its lesson. Every character is introduced exactly once. Traditional
forms, radicals and examples are missing data, not errors: they need a licensed, registered
source and a reviewer, never guessing. The offline library and character pages say
"No traditional form recorded".

## Content file format

The schema is in `src/features/curriculum/content-schema.ts`. Every object is strict: an
unknown or misspelt field is an error, never silently dropped (D-111). The top level may have
a `$comment` for editors.

| Path                                                                                         | Required                                           | Notes                                                                                        |
| -------------------------------------------------------------------------------------------- | -------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `curriculum.slug`, `name`, `framework`, `version`, `source`, `licenseStatus`, `verification` | yes                                                | `framework`: `HSK_2_0`, `HSK_3_0` or `CUSTOM`. `verification` must be `PROVISIONAL` (D-074). |
| `curriculum.description`, `curriculum.sourceRefs`                                            | `sourceRefs` yes, when validated with the register | Ids from `content/sources.json`.                                                             |
| `level.level`, `level.name`                                                                  | yes                                                | HSK 2.0 has levels 1–6, HSK 3.0 and `CUSTOM` 1–9.                                            |
| `characters.<hanzi>.pinyin`, `.meaning`                                                      | yes                                                | One syllable with tone marks. The key is one character, in NFC.                              |
| `characters.<hanzi>.alternatives`                                                            | no                                                 | Other readings, one syllable each.                                                           |
| `characters.<hanzi>.traditional`                                                             | no                                                 | One character; leave it out when it equals the simplified form.                              |
| `characters.<hanzi>.radical`                                                                 | no                                                 | One Han character or a Kangxi/CJK radical form.                                              |
| `characters.<hanzi>.sourceRefs`, `.editions`                                                 | no                                                 | Edition tags need an approved `OFFICIAL_LIST` source.                                        |
| `units[].slug`, `title`, `lessons`                                                           | yes                                                | Slugs: lowercase letters, digits, hyphens; unique in the file.                               |
| `units[].lessons[].slug`, `title`, `words`                                                   | yes                                                | Lesson slugs are unique within their unit.                                                   |
| `…words[].simplified`, `pinyin`, `meaning`                                                   | yes                                                | One pinyin syllable per character.                                                           |
| `…words[].traditional`, `partOfSpeech`, `source`, `sourceRefs`, `editions`, `example`        | no                                                 | `traditional` must agree with each character's own entry.                                    |
| `…words[].example.zh`, `pinyin`, `en`, `sourceRef`, `verification`                           | all, if `example` is given                         | `verification` must be `PROVISIONAL`.                                                        |

Characters carry no decompositions or components. Those come only from a registered
components source through `features/curriculum/components.ts` (D-106), and the validator refuses
`components`, `decomposition`, `decompositions` and `parts` fields.

### Adding lessons and vocabulary

1. Add words to a lesson in the content file. Define every new character in `characters`, with
   its reading and gloss from a registered source. Never fill in readings, glosses, traditional
   forms or examples from memory or an unregistered dataset.
2. Cite the source ids (`sourceRefs`). Leave everything `PROVISIONAL`.
3. Run `npm run content:validate -- <file>` until it reports no errors. Read every warning:
   warnings marked "needs review" go to a reviewer, not to a quick fix.
4. Run `npm run content:preview -- <file>` to see what would change in the database.
5. Import as drafts (`npm run content:import -- <file> --draft`, or Admin → Import), preview the
   lessons as a learner, then publish.
6. Ask a content reviewer to review it in Admin → Review (see the review workflow below).

## Review workflow (M14-b)

| Status      | Means                                                    | Set by                                                                     |
| ----------- | -------------------------------------------------------- | -------------------------------------------------------------------------- |
| PROVISIONAL | No current approval of this exact version                | Creation, imports, edits; the system after a change; a request for changes |
| REVIEWED    | One content reviewer approved this exact version         | A reviewer who didn't change or import it, with owner-approved sources     |
| VERIFIED    | A second, different reviewer approved it, licences known | A reviewer other than the first, who didn't change or import it            |

Details and conditions: DECISIONS.md, "Review status: what each value means and who sets it".

Only Content reviewers and Super Admins (`curriculum:review`) change verification, in
Admin → Review. Editors can't: the edit forms have no verification field, and the server refuses
changes.

- **What an approval covers:** one exact version, by fingerprint. Editing the content or its
  sources afterwards returns it to Provisional, with an audit entry.
- **Self-review:** nobody can approve a version they changed or imported.
- **Sources:** approval needs owner-approved sources, the same rule as imports, so nothing can
  be approved until the owner approves the source register entries.
- **Curricula:** a curriculum can be approved once every character and word it teaches is.
- **History:** every decision is kept.
- **Progress:** shown on the review page and on Content quality, and by
  `npm run content:provenance -- --reviews`.
- **Repeats:** a second approval of an already-approved version is refused.
- **Verified needs two reviewers (D-075):** someone approves the version as Reviewed, then a
  different reviewer approves the same version as Verified. Nobody may verify what they
  reviewed, changed or imported, Super Admins included.
- **Withdrawing a source approval** (owner, in `content/sources.json`): once that change is
  deployed, the queue shows affected approvals as changed. Run
  `npm run content:provenance -- --reconcile` to preview, then add `--apply` to return them to
  Provisional (audited).

## Sources and editions (M14)

Every content file must cite at least one id from the source register,
`content/sources.json`, in `curriculum.sourceRefs`; files without it no longer validate or
import (CLI or admin). Characters and words may add their own `sourceRefs`, optional
`editions` tags (HSK 2.0 level, HSK 3.0 level, HSK 3.0 handwriting) and, for words, one
`example` with its own `sourceRef` and verification (`PROVISIONAL` only). Edition tags need an approved
`OFFICIAL_LIST` source, and none is registered. `npm run content:provenance` reports what is
unreviewed or unsourced. See docs/CURRICULUM_PROVENANCE_PLAN.md and D-060.

## Validation (`npm run content:validate [file]`)

`validateCurriculumText` (file text) and `validateCurriculumContent` (parsed value) in
`src/features/curriculum/validate-content.ts`. Every issue gives the path of the record and
field, for example `units.0.lessons.2.words.1.pinyin`. Validation never changes the content.
The CLI, the report and Admin → Import validate the file's text; the importer validates again
and refuses content with errors (`ContentValidationError`), so no caller can skip it (D-111).

**Errors (nothing is imported):**

| Check                                                                               | Example path                           |
| ----------------------------------------------------------------------------------- | -------------------------------------- |
| Not valid JSON, with line and column                                                | `file`                                 |
| A key defined twice in one object (JSON would keep only the last)                   | `characters.好`                        |
| Missing required field, wrong type, unknown or misspelt field                       | `units.0.lessons.0.words.1.tradtional` |
| Decomposition fields on a character                                                 | `characters.好.components`             |
| Pinyin with tone numbers, text that isn't pinyin, two tone marks in one syllable    | `…words.0.pinyin`                      |
| Word pinyin syllables ≠ characters; a character reading that isn't one syllable     | `characters.好.alternatives.0`         |
| Non-Chinese text in Hanzi fields; compatibility code points (not NFC)               | `characters.豈`                        |
| Duplicate unit slug, lesson slug in a unit, or word (simplified + pinyin)           | `units.1.slug`                         |
| A word using a character not defined in `characters`                                | `units.0.lessons.0.words.2`            |
| A level the framework doesn't have (HSK 2.0 above 6)                                | `level.level`                          |
| A word's traditional form with another length, or disagreeing with its character's  | `…words.1.traditional`                 |
| A traditional form or radical that isn't a single character                         | `characters.你.radical`                |
| An example whose pinyin uses tone numbers                                           | `…words.0.example.pinyin`              |
| A status other than PROVISIONAL; sources missing or not approved for what they back | `curriculum.verification`              |

**Warnings (for a reviewer; never fixed automatically):**

- a tone mark not on the vowel the standard rule puts it on;
- a word reading that differs from its characters' recorded readings;
- a traditional form for a character with none recorded ("needs review"), or one equal to the
  simplified form;
- an edition tag for another level than the file's ("needs review");
- an example that doesn't contain its word;
- two characters with the same gloss;
- a character no word uses, or without stroke data (its writing exercises are skipped);
- lesson size above the suggested limits; licence status UNKNOWN.

## Preview, coverage and quality report (M7)

- `npm run content:preview -- [file]` shows what an import would change (read-only). The admin
  **Validate** button shows the same.
- `npm run content:coverage -- [file] --list words.txt` compares the content with an
  authoritative word list you supply (one word per line, optional `<TAB>pinyin`).
- `npm run content:report -- [file] --out report.md` writes the quality report. The admin
  equivalent is `/admin/content-quality`.

## Import (`npm run content:import [file] [--draft]`)

`src/features/curriculum/import-content.ts` validates again (D-111), then runs as a single
transaction and is idempotent:

- Upserts on stable keys: curriculum slug, level number, unit/lesson slugs, `hanzi`,
  `simplified` + `pinyin`, exercise `key`.
- Is **non-destructive**: it never deletes characters, words or exercises. A word removed from a
  lesson is only detached from that lesson.
- Increments `Lesson.contentVersion` when a lesson's word list changes.
- Publishes new lessons unless `--draft` is passed. Existing lessons keep their status.
- **Protects reviewed content (D-038):** files are always PROVISIONAL (D-074), so an import
  never overwrites a REVIEWED or VERIFIED character's or word's reading or gloss. Every change to an existing shared record gets a
  ContentRevision.
- Learners see a curriculum's lessons only while the **curriculum** is published (D-037).

Generated exercises per lesson, in order:

1. `GUIDED_STROKE` for each character the lesson introduces.
2. `MEANING_TO_HANZI` and `PINYIN_TO_HANZI` for each word, e.g. prompt `nǐ hǎo` → answer 你好.
3. `FREEHAND_WRITING` for each newly introduced character.

Each exercise stores its evaluation config: experimental weights (recognition 0.35, stroke
order 0.25, direction 0.15, shape 0.25) and an identity gate, so a wrong character can never
pass on other scores alone.

## Adding HSK 2–6 or HSK 3.0

Follow the pathway in `docs/M7_CURRICULUM_AND_LEARNING.md`. You need a licensed word list,
`content:coverage`, a content file per level, then validate, preview, import as a draft,
review and publish. Never generate readings or glosses and label them official. Levels of the
same curriculum unlock in order (D-039).

## Editing in the admin (M4)

Staff with `curriculum:write` can create and edit curricula, levels, units, lessons,
characters, words and exercises under **Admin**. Every save stores a revision snapshot and an
audit entry.

- **Lesson words:** one per line as `你好 | nǐ hǎo`. Saving regenerates the lesson's
  characters and exercises with the same rules as the importer. Characters are "new" only if
  no earlier lesson in the level teaches them. Hand-written exercises are kept.
- **Characters:** stroke data is attached automatically from `hanzi-writer-data` when it
  exists. A character without stroke data can't be written in exercises.
- **Words:** the written form and pinyin identify a word and can't be edited. Meaning edits
  update the generated prompts.
- **Exercises:** the prompt wording, hint, difficulty and status can be edited. Draft or
  Archived exercises are hidden from learners and not required for completion.
- **Import:** _Admin → Import_ validates and imports JSON in this format. New lessons arrive
  as drafts.
- **Publishing:** preview a lesson as a learner, then publish. Don't mark content Verified
  unless a qualified reviewer has checked it.
