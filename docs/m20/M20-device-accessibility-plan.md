# M20 Gate 5: devices and accessibility

## Status

| Item                                                         | Status                                                                                                                     | Evidence                                                                                                                  |
| ------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Chromium desktop and mobile emulation (Pixel 7)              | **VERIFIED** (automated)                                                                                                   | `ci:local` and GitHub CI e2e; axe WCAG 2.1 A and AA, light and dark                                                       |
| WebKit desktop and iPhone emulation                          | **VERIFIED** (automated, 2026-11-30, local)                                                                                | Full suite: 55 passed, 0 failed, 25 skipped, including offline and the axe audits                                         |
| Firefox desktop                                              | **FAILING** in CI (3 advisory). It can't be reproduced locally: launch fails with `spawn UNKNOWN`, a missing VC++ runtime. | See the continuation report, Firefox                                                                                      |
| Physical Android phone, iPhone, Android tablet, iPad, stylus | **NOT TESTED**                                                                                                             | No devices are available to the agent                                                                                     |
| PWA install, real offline mode, orientation on devices       | **NOT TESTED**                                                                                                             | —                                                                                                                         |
| Screen reader (NVDA, VoiceOver, TalkBack)                    | **NOT TESTED**                                                                                                             | Automated axe isn't human validation                                                                                      |
| Handwriting accuracy on real writers                         | **NOT VALIDATED**                                                                                                          | M13: synthetic diagnostics only, and the study awaits the owner (D-083). Disputes (D-081) let learners flag wrong grades. |

## Manual device checklist (owner or tester; about 45 minutes per device)

Use a synthetic invite account on **staging**. Log the device, OS, browser and results in
`docs/m20/`.

1. **Install the app:** add to home screen, launch it, and confirm the icon and splash screen.
2. **Get started:** register with the invite, onboard (keyboard on tablets), and take the
   placement check.
3. **Lesson:**
   - Start lesson 1.
   - **Guided trace** with a finger, then with a stylus (if available).
   - **Freehand** with a finger. Check palm rejection with a stylus.
   - Rotate to landscape mid-exercise: the canvas must fit and the ink must survive.
4. **Feedback:** write a wrong character. The feedback must be clear, and Retry must work.
5. **Finish:** complete the lesson. Progress and XP update, and the next lesson unlocks.
6. **Offline:**
   1. Download the lesson.
   2. Switch on airplane mode.
   3. Open the app and practise offline.
   4. Switch airplane mode off, and confirm it syncs and progress appears.
7. **Review:** do the review session when something is due (you may need to wait).
8. **Preview:** open a locked lesson's character and practise it. The notice must say it doesn't
   count, and XP must be unchanged.
9. **Vocabulary:** browse and search the vocabulary page (if #54 is merged).
10. **Profile:** change the daily goal, log out, and log in again.
11. **Error handling:** go offline in the middle of a save. Expect "Saved on this device" and a
    later sync.

## Screen-reader plan (about 2 hours)

| Tool                               | Platform      |
| ---------------------------------- | ------------- |
| NVDA (free) with Firefox or Chrome | Windows       |
| VoiceOver                          | iOS and macOS |
| TalkBack                           | Android       |

Go through these flows, and log each problem with its severity:

- **Onboarding:** the radio groups announce their group name, the arrows move the selection, and
  each new question is announced (M19 F-03, F-04).
- **Placement:** "Question N of M" is announced, and so is the result.
- **Lesson exercise:**
  - the prompt is announced;
  - the canvas is announced as "Writing area…";
  - Check and Skip are reachable;
  - the result is announced (the existing focus move after Check).
- **Guided quiz:** the stroke count is announced (live region).
- **Review queue, Progress, Profile:** the danger zone is announced as a destructive action.
- **Known limit:** writing needs a pointer. Skip is the documented alternative (D-019).

## Handwriting in the beta

- **Tell testers** that grading is provisional, and that "Grading looks wrong?" sends a dispute.
- **Collect** disputes and, if consented and approved, lab samples (M12). They are evidence for
  M13.
- **Don't change** thresholds without real-sample evidence (`HANDWRITING_VALIDATION.md`).
