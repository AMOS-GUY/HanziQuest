# M20: getting a pilot tester onto staging

The owner asked on 2026-12-04 to get the first D-086 pilot tester onto staging. This page lists
what is done, what only the owner can do, how the invite is created and delivered, how a
forgotten password is handled, and the guide the tester receives. It never names the tester:
this repository is public.

## Status (2026-12-04)

| Step                                                    | State                                                                                  |
| ------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| D-087 (privacy notice, minimum age 16, retention)       | Merged (#73)                                                                           |
| D-088 (pilot enforced in code)                          | Merged (#74)                                                                           |
| GitHub `staging` environment                            | Exists. Required reviewer: the owner. Deployments from `main` only. **No secrets yet** |
| Neon project `hanziquest-staging`                       | **Not created**                                                                        |
| Render service `hanziquest-staging`                     | **Not created** (the URL answers 404)                                                  |
| Staging Super Admin                                     | Not seeded                                                                             |
| Staging acceptance suite                                | Not run against staging (14/14 against the local rehearsal)                            |
| Staff reset links on staging (D-089)                    | In `render.staging.yaml`                                                               |
| Tester's age (16+)                                      | **Unconfirmed**                                                                        |
| Legal placeholders (jurisdiction, 16–17, governing law) | **Still open** (`M20-pilot-privacy-and-retention.md`)                                  |

## What only the owner can do

These steps need the owner's own accounts and secrets. An agent must not type passwords,
connection strings, auth secrets or deploy hooks into any form.

1. **Sign in to (or create) Neon and Render.** Create the Neon project `hanziquest-staging`
   (Frankfurt, maximum 0.25 CU), as in `docs/M11_STAGING_CONFIGURATION.md` step 1. Keep the pooled
   and direct URLs in the password manager.
2. **Backup key:** `age-keygen -o hanziquest-staging-backup.key`. Keep the private key offline.
3. **Render:** New → Blueprint → this repository → `render.staging.yaml`. Enter
   `DATABASE_URL` (pooled), a new `AUTH_SECRET` (`openssl rand -base64 32`) and
   `AUTH_URL=https://hanziquest-staging.onrender.com`. The Blueprint already sets `APP_ENV`,
   `AUTH_TRUST_HOST`, `TRUSTED_PROXY_HOPS`, `DATABASE_POOL_MAX` and `PASSWORD_RESET_LINKS=on`
   (D-089). Add `REGISTER_LIMIT_PER_HOUR=20`. Leave `SENTRY_DSN` and `REGISTRATION_MODE` unset.
   Copy the deploy hook (Settings → Deploy Hook).
4. **GitHub → Settings → Environments → `staging` → secrets:** `DEPLOY_HOOK_URL`,
   `DIRECT_DATABASE_URL` (the direct URL with `sslaccept=strict`), `BACKUP_AGE_RECIPIENT` (the
   `age1…` public key) and `APP_URL` (`https://hanziquest-staging.onrender.com`).
5. **Deploy:** Actions → "Deploy staging (manual)" → the merge commit SHA of #74 on `main`,
   confirm `deploy staging`, then approve the run (you are the environment's reviewer). The
   workflow checks the database, takes an encrypted backup, migrates, marks the new database
   `staging` and waits for readiness.
6. **Seed the staging Super Admin** once, from your machine, after the first deploy has marked
   the database. In PowerShell, with the **direct** URL from your password manager:

   ```powershell
   $env:SEED_TARGET="staging"; $env:DATABASE_URL="<direct staging URL>"; $env:SEED_ADMIN_EMAIL="<your staff email>"; $env:SEED_ADMIN_PASSWORD="<12+ characters>"; npm run db:seed
   ```

   The seed refuses any database not marked `staging`. Close the terminal afterwards so the
   values don't linger. Sign in once at the staging URL and finish onboarding.

7. **Acceptance:** create a **Synthetic test accounts** invite and run `npm run test:staging`
   with the variables in `docs/M11_STAGING_ACCEPTANCE.md`. All tests must pass.

## Before inviting the tester

Both of these come from D-086 and D-087, and neither can be assumed:

- **Age.** The tester must be at least 16. If they are 16 or 17, the safeguards question for
  that age group (guardian consent or other safeguards under the applicable law) is still open.
  In that case the owner decides it first, and the decision is recorded. An adult tester isn't
  affected by it.
- **Legal placeholders.** The privacy notice and terms still show `[jurisdiction]` placeholders
  and `LEGAL_VERSION` hasn't been bumped. D-087 planned the bump "after review, before the first
  invite". Inviting before that is the owner's call to make and to record, not something to
  assume.

## Creating and delivering the invite

Create the invite **on the day it is sent**: the code is shown once and expires.

1. Sign in as the staging Super Admin → **Admin → Invites**. **Pilot testers** must show 0
   registered and 0 invited.
2. Purpose **Pilot tester**, uses **1**, valid for **3** days (1–7 allowed). Label: "Pilot
   tester A" (no names or emails).
3. Copy the code. **Pilot testers** now shows one slot reserved and one free.
4. Send the guide below with the URL through one channel, and the code through a different one
   (for example email for the guide, a text message for the code).
5. After registration: **Admin → Users** shows the account with "Pilot tester (Learner only)" and
   only the Learner role. **Pilot testers** shows 1 registered.

If the code is lost or expires unused, revoke it (if it hasn't expired) and create a new one. The
slot is released. Never create a second account for the same tester.

## Forgotten password (D-089)

A new account would use the second lifetime slot, so it is never the answer. Staging has
staff-issued reset links on for the pilot (`render.staging.yaml`, D-089); production doesn't.

1. The tester asks for help **from the email address on their account** (or you ask them to
   confirm by replying from it). Don't accept a request from another address or chat handle.
2. Admin → Users → search their email → the account → **Password reset**. Reason, for example
   "Pilot tester A locked out, confirmed by email". **Create reset link**. It is shown once.
3. Paste the link into a reply to **that email address** only. Never into chat, tickets or notes.
4. The tester opens it within **24 hours** and chooses a new password. The link works once;
   their other sessions are signed out. They then log in normally.
5. If it expired or was lost, create a new link (the old one is cancelled). Don't resend an old
   one.

What it doesn't do: it creates no invite, no account and no registration, so the slot count
doesn't change (tested in `tests/integration/d088-pilot.test.ts`; the staging acceptance suite
runs the whole flow with a synthetic learner). The audit log records the link's creation and
use, never the token. Accepted limitation (D-047): whoever creates a link could use it.

## Running the pilot

- **Monitor:** Admin → Invites → **Pilot testers** (registered, invited, free). Admin → Users
  (the tester shows "Pilot tester (Learner only)"). Admin → Feedback for their reports. Admin →
  Audit logs for invites, resets and deletions.
- **Revoke an unused invite:** Admin → Invites → the invite → **Revoke**. Its slot is released.
  A used slot is never released.
- **Roles:** never needed. The server refuses any staff role for a pilot tester.
- **Feedback with personal data:** Admin → Feedback → the item → **Delete** with a reason
  (Super Admin only). The audit entry never contains the message.
- **Account deletion:** the tester can delete their own account in Profile. Their slot stays
  used. Replacing a tester needs the owner's separate approval (D-088).
- **Retention (automatic, staging only):** audit records and feedback after 90 days, expired
  rate-limit records continuously. Encrypted deploy backups expire after 30 days (artifact
  retention).
- **Closing the pilot:** within 30 days of the end date, run a dry run, then apply:

  ```powershell
  npm run staging:ops:pilot-close -- --ended YYYY-MM-DD
  ```

  ```powershell
  npm run staging:ops:pilot-close -- --ended YYYY-MM-DD --apply
  ```

  It reads `.env.staging.local`, refuses any database not marked `staging`, deletes only pilot
  tester accounts and their learning data, and reports (never deletes) unexpected accounts.

## Pilot test checklist

For the owner's own pass with a synthetic account before the invite, and to give the tester
structure. "Verified" means covered by the automated suites listed; everything else must be
checked by hand on staging.

| Area                     | What to try                                                                     | Automated evidence                       |
| ------------------------ | ------------------------------------------------------------------------------- | ---------------------------------------- |
| Invitation               | Register without a code, with a wrong code, with the real code                  | Staging suite, e2e, integration          |
| Login and logout         | Log in, reload, log out, log in on a second device                              | Staging suite (sessions), e2e            |
| Onboarding               | Answer the questions, take or skip the placement check                          | Staging suite, e2e                       |
| Learning path            | The HSK 1 starter course opens; lessons unlock in order                         | e2e                                      |
| Lessons and exercises    | Watch, trace, write; every exercise type in the first lessons                   | e2e (partial)                            |
| Writing and stroke order | Correct writing; a reversed stroke; wrong order; a missing stroke; another char | Unit (engine), e2e; real ink: by hand    |
| Progress saving          | Finish a lesson, reload, check Progress and XP                                  | Staging suite (XP), integration          |
| Review and SRS           | Come back the next day and open Review                                          | Integration; next-day behaviour: by hand |
| XP and streaks           | XP after a lesson; streak after two consecutive days                            | Integration; real days: by hand          |
| Vocabulary               | Browse Vocabulary and Characters, open a character                              | e2e                                      |
| Offline                  | Download a lesson, airplane mode, practise, reconnect                           | e2e (production build); by hand on phone |
| Mobile layout            | Phone with finger, tablet with stylus                                           | e2e mobile viewport; real devices: hand  |
| Error states             | Wrong password 11 times; open a missing page; lose the connection mid-lesson    | Staging suite (limiter), e2e             |
| Session persistence      | Close and reopen the browser; change the password on one device                 | Staging suite                            |
| Privacy and account      | Read the privacy notice and terms; edit profile; delete the account             | e2e, integration                         |
| Password recovery        | Owner-issued reset link (D-089)                                                 | Staging suite, integration               |

## The tester's guide

Copy it, fill in the date and the contact channel. Never add passwords, database URLs, `.env`
files or staff credentials.

> **Welcome to the HanziQuest pilot**
>
> Thank you for helping test HanziQuest, an app for learning to write Chinese characters. This
> is a private test version with at most two testers.
>
> **1. The address.** Open **https://hanziquest-staging.onrender.com** in Chrome, Edge, Firefox or
> Safari. The site sleeps when nobody uses it, so the first visit can take about a minute to
> load. That's normal. You'll see a "Staging" banner: that's the test version.
>
> **2. Your invitation code.** I'll send it to you separately. It works once and expires on
> **[date]**. If it expires before you use it, tell me and I'll send a new one.
>
> **3. Register.** Choose **Join the quest** (or go straight to
> https://hanziquest-staging.onrender.com/register) and enter:
>
> - an email address you actually read (it's your login, and I'd use it to help if you forget
>   your password; the app never emails you);
> - a display name (a first name or nickname is enough);
> - a password of at least 10 characters that you don't use anywhere else. Save it in a password
>   manager. Nobody else knows it, including me;
> - the invitation code.
>
> Read the privacy notice and the beta terms (linked on the form), confirm that you are at least
> 16, and accept the terms. Then answer the short onboarding questions.
>
> **4. Logging in later.** Go to the same address and choose **Log in** with your email and
> password. After 10 wrong passwords, logging in is paused for a while.
>
> **5. What to test first.**
>
> 1. The first lesson: watch the stroke order, trace each character, then write it from memory.
> 2. Mistakes on purpose: a stroke backwards, strokes in the wrong order, a missing stroke, a
>    different character. Does the feedback match what you did?
> 3. Use it on a phone or tablet with your finger or a stylus, and on a computer with a mouse.
> 4. Come back the next day and open **Review**.
> 5. Download a lesson, switch on airplane mode, practise, then go back online.
>
> The **Beta guide** (link at the bottom of the site) has more ideas and the known limitations.
>
> **6. Reporting bugs and feedback.** Use **Feedback** in the menu (or Profile → Send feedback).
> Choose "Bug", "Handwriting" or the closest type, and say what you did, what you expected and
> what happened. For grading problems, name the character. The page and your browser type are
> attached automatically.
>
> **7. Please don't submit** passwords, your address, phone number, ID numbers, health or school
> information, or anyone else's personal details, in feedback or anywhere in the app. Don't
> upload or paste anything that isn't yours. If you find a security problem, don't test it
> further: tell me directly instead of using the feedback form.
>
> **8. Access problems.** If you can't register, can't log in, forgot your password or the site
> won't load after two minutes, contact me at **[contact channel]**. Say what you tried and what
> the page said. Never send me your password; I'll never ask for it.
>
> You can delete your account at any time in Profile. Thank you!
