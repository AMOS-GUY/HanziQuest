# Character components (D-106)

Status: **data model only**. The tables exist and are validated, but they are empty. Nothing is
shown to learners, and the repository has no component data. Owner approval: 2026-12-07.

## Model

```
Character ─┬─< CharacterDecomposition (one per script form) ─< DecompositionComponent >─ Component
           │        └── radical? ───────────────────────────────────────────────────────┘     │
           └──────────────────────────────── (0..1) a component that is also a character ──────┘
```

- **`Component`**: one row per written form (`form` is unique, NFC, exactly one code point). It
  is shared by every character that contains it. When the form is also a stored character,
  `characterId` points to that character, so the character is never duplicated. Optional:
  `name` (a neutral label from the source), `kangxiRadical` (1–214), `strokeCount`.
- **`CharacterDecomposition`**: how one script form of a character is built. One per
  `(characterId, script)`, where `script` is `SIMPLIFIED` or `TRADITIONAL`, because the two forms
  can be built differently. `structure` is the first-level layout, matching the Unicode
  Ideographic Description Characters (⿰ ⿱ ⿲ ⿳ ⿴ ⿵ ⿶ ⿷ ⿸ ⿹ ⿺ ⿻), or `ATOMIC`.
  `radicalId` is the dictionary radical, when the source gives one (it need not be a
  first-level component).
- **`DecompositionComponent`**: the ordered first-level components (`position` 0, 1, 2). The
  same component may appear at more than one position. `role` is `UNSPECIFIED` unless a
  reviewed source says `SEMANTIC`, `PHONETIC` or `FORM`. It is never inferred.

Deeper levels aren't stored twice: when a component is also a character, its own decomposition
continues the tree.

All three tables carry `sourceRefs`, `verification` (starts `PROVISIONAL`), `reviewerRole` and
`reviewedAt`, like the rest of the curriculum.

## Rules

They are enforced in `src/features/curriculum/components.ts` and, where possible, in the database.

| Rule                                                                          | Where                           |
| ----------------------------------------------------------------------------- | ------------------------------- |
| Every write cites a registered source that `provides: ["components"]`         | service                         |
| No such source is registered yet, so nothing can be written                   | `content/sources.json`          |
| One component row per form; no component duplicates a character               | unique `form`, `characterId`    |
| One decomposition per character and script                                    | unique `(characterId, script)`  |
| One component per position; positions ≥ 0                                     | unique index, CHECK             |
| Component count matches the layout (ATOMIC 0, ⿲ ⿳ 3, others 2)              | service                         |
| A character never contains itself, directly or through its components (cycle) | service, under an advisory lock |
| Components must exist before a decomposition uses them                        | service                         |
| A TRADITIONAL decomposition needs a distinct traditional form                 | service                         |
| Kangxi radical 1–214; stroke count > 0; form not blank                        | CHECK                           |
| Reviewed or verified rows are never overwritten                               | service                         |
| A component in use can't be deleted                                           | FK `RESTRICT`                   |
| Every write records an audit entry in the same transaction                    | service                         |

Lookup: `charactersWithComponent(form)` lists the characters whose stored decomposition contains
a component at the first level. It uses the `DecompositionComponent.componentId` index and is the
base for future component search.

## Migration

`20261206163122_character_components` is additive. It adds three enums, three new tables, their
indexes and four CHECK constraints. It changes no existing table, so existing curriculum and
learner progress are untouched. `npm run db:check-migrations` passes, and a unit test checks that
the migration only creates. The FK graph stays acyclic; `Component` has no self-reference,
because the backup tools need a topological order.

## Limitations

- **No data.** Decompositions, radicals and roles need a reviewed, licensed source. The owner
  registers it in `content/sources.json` with `provides: ["components"]` (D-060 approval rules).
  Nothing is guessed or imported.
- **First level only.** Deeper structure exists only where a component is itself a stored character.
- **One code point per form.** Components Unicode doesn't encode can't be stored. Kangxi
  Radicals block code points (⼥) are refused in favour of the unified ideograph (女).
- **Not in the review fingerprint yet.** Learners don't see components. Before any learner UI,
  component rows must join the content-review fingerprint (v2 → v3, D-076) and the review queue.
- **No admin editor, import path or learner UI.** These come after a source is chosen
  (`docs/V3_PROPOSALS.md` §1).
- `Character.radical` (the existing free-text field) is unchanged and still unreviewed. It is
  not linked to this model.
