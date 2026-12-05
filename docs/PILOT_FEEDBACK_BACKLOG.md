# Pilot feedback backlog

A structured list of what pilot testers report, so every report is triaged and traceable. It
holds **no personal data**: no names, emails, usernames, device serials or screenshots of
accounts. Refer to testers as `T1`, `T2`, … (the owner keeps the mapping outside the
repository). Anything a tester types in the app's feedback form on a local install stays on
their computer; testers send reports to the owner, who copies the substance here.

## How to add an entry

One row per distinct problem or idea. If a second tester reports the same thing, add their code
to the existing row instead of a new one.

| Field    | Values                                                                                      |
| -------- | ------------------------------------------------------------------------------------------- |
| ID       | `PF-001`, `PF-002`, …                                                                       |
| Release  | The tag tested, e.g. `pilot-testing-v2`                                                     |
| Area     | install · learning path · writing · review · library · progress · offline · account · other |
| Kind     | bug · confusing · idea · praise                                                             |
| Severity | blocker (can't continue) · major (wrong result or data) · minor · cosmetic                  |
| Testers  | `T1`, `T2`                                                                                  |
| Summary  | What happened, in one or two sentences, without personal data                               |
| Status   | new · triaged · planned (PR/issue link) · fixed (release) · won't fix (reason)              |

Handwriting grading complaints are evidence, not corrections: thresholds change only with
real-sample evidence (`docs/HANDWRITING_VALIDATION.md`). Record them with Area `writing` and
link a dispute if one was filed.

## Entries

| ID  | Release | Area | Kind | Severity | Testers | Summary | Status |
| --- | ------- | ---- | ---- | -------- | ------- | ------- | ------ |

_No reports received yet._

## What to ask testers for `pilot-testing-v2`

- Does the Characters search find what you type, including pinyin without tones?
- After a few lessons, does "Needs work" pick the characters you actually find hard?
- Are the Progress numbers understandable?
- Does saving words work, and does the bottom menu fit your phone?
