# Testing HanziQuest on your own computer

For a tester who runs the real application locally while the online staging server isn't
available. Everything stays on your computer: your own database, your own secret and your own
accounts. Nothing you do here reaches the owner or any server.

Developers: `docs/DEVELOPER_ONBOARDING.md` has the full developer setup. This page is the short
path to a working app.

**Checked on 2026-12-05:** a fresh clone on Windows 11 with Node 24. The CI workflow
`local-install.yml` repeats the same steps on fresh Windows, macOS and Linux machines.

**Releases:** `pilot-testing-v3` (current) adds smarter review rounds and a review
dashboard, Today's plan and weekly challenges (no rewards) on Home, tone shapes and a Listen
button (your device's computer voice, clearly labelled), and practice checks (multiple choice,
not an exam). `pilot-testing-v2` added the Characters and Words lists, saved words, "needs
work" practice and Progress figures. The release notes on GitHub list what to look at. Already
on v1 or v2? Follow section 4 to update: it applies the new database migrations and keeps your
progress. Report what you find to the owner, who keeps
`docs/PILOT_FEEDBACK_BACKLOG.md` (no personal data).

## 1. What you need

- **Git** and **Node.js 24** (any 24.x; `node -v` shows it). The app accepts 20.19 or later, but
  it is tested with 24.
- About **2 GB** of free disk space, and an internet connection for the first install.
- Chrome, Edge or Firefox. No Docker and no PostgreSQL install are needed.

## 2. First installation (about 10 minutes)

Commands are for **PowerShell** on Windows. On macOS or Linux, use the same commands in a
terminal; only step 3 differs (see the note there).

1. Get the code:

   ```powershell
   git clone https://github.com/AMOS-GUY/HanziQuest.git
   ```

   ```powershell
   cd HanziQuest
   ```

2. Install the dependencies:

   ```powershell
   npm install
   ```

3. Create your settings file. It holds a secret that only your computer knows:

   ```powershell
   Copy-Item .env.example .env
   ```

   (macOS or Linux: `cp .env.example .env`.) Then generate a secret:

   ```powershell
   node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
   ```

   Open `.env` in a text editor and paste the printed value between the quotes of
   `AUTH_SECRET=""`. Change nothing else. **Never share or commit `.env`.**

4. **Terminal 1:** start your local database and leave it running:

   ```powershell
   npm run db:local
   ```

   Wait for "Local PostgreSQL running on port 5433". The first start takes a minute.

5. **Terminal 2** (a new terminal, in the `HanziQuest` folder): create the tables and load the
   HSK 1 starter course:

   ```powershell
   npm run db:deploy
   ```

   ```powershell
   npm run db:seed
   ```

6. Still in terminal 2, start the app:

   ```powershell
   npm run dev
   ```

7. Open **http://localhost:3000**. Choose **Join the quest**, register with any email address
   (it's only a login name here: nothing is emailed), a password of at least 10 characters, and
   confirm the age and terms boxes. Then do the short onboarding.

The first visit to each page is slow while the app compiles it. That's normal in `npm run dev`.

## 3. Every time after that

Two terminals, both in the `HanziQuest` folder:

```powershell
npm run db:local
```

```powershell
npm run dev
```

Then open http://localhost:3000 and log in. Your accounts and progress are kept between runs.

**To stop:** press `Ctrl+C` in each terminal (the app first, then the database).

## 4. Getting the latest version

Stop both terminals, then:

```powershell
git pull
```

```powershell
npm install
```

Start the database (terminal 1), then in terminal 2:

```powershell
npm run db:deploy
```

```powershell
npm run db:seed
```

Then `npm run dev` as usual. Your progress is kept.

## 5. What to test

Start with these, then follow your curiosity:

1. **First lesson:** watch the stroke order, trace each character, then write it from memory.
2. **Mistakes on purpose:** a stroke backwards, strokes in the wrong order, a missing stroke, a
   different character. Does the feedback match what you did?
3. **Progress:** finish a lesson, then check **Progress** (XP) and **Learn** (the next lesson
   unlocks). Stop and restart both terminals, log in again: everything should still be there.
4. **Characters:** open a character page (for example from a lesson) and play its stroke order.
5. **Review:** come back the next day and open **Review**.
6. **Account:** log out and in; change your password in **Profile**; read the privacy notice and
   terms; try **Delete my account** with a spare account.
7. **Errors:** a wrong password, a page that doesn't exist (`/nothing-here`), stopping the app in
   the middle of a lesson.

**Phone layout:** in Chrome or Edge, press `F12`, then the phone icon (device toolbar), and pick a
phone. Real phones can't reach your computer's local app safely, so test phones on the online
staging server once it exists.

**Offline and "install app"** only work in the production build. Optional:

1. In `.env`, set `REGISTRATION_MODE="open"` (only needed to register new accounts in this mode).
2. Stop `npm run dev`, then:

   ```powershell
   npm run build
   ```

   ```powershell
   npm start
   ```

3. Open http://localhost:3000, open a lesson so it downloads, switch the browser to offline
   (`F12` → Network → Offline), practise, then go back online.

## 6. Reporting bugs and feedback

The app's **Feedback** page saves into _your_ local database, so the team never sees it. Instead:

- **Send your reports to the owner** through the channel you agreed: what you did, what you
  expected, what happened, the page address, and a screenshot if it helps.
- Or open a **GitHub issue** in the repository. The repository is **public**: never put personal
  details, passwords or your `.env` in an issue.

**Never share:** your `.env`, your `AUTH_SECRET`, your passwords, or the `.local` folder (it
holds your database).

## 7. Troubleshooting

| Problem                                                    | Fix                                                                                                                                                                                                                                      |
| ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm install` fails                                        | Check `node -v` (24.x). Delete the `node_modules` folder and run `npm install` again.                                                                                                                                                    |
| `db:local` says the port is in use                         | Another database is on 5433. Run `npm run db:local` with another port: PowerShell `$env:LOCAL_PG_PORT="5434"; npm run db:local` (macOS/Linux `LOCAL_PG_PORT=5434 npm run db:local`), and change `5433` to `5434` in both URLs in `.env`. |
| `db:local` fails after a crash or power cut                | Make sure no `postgres` process is still running (Task Manager), then delete `.local/postgres/postmaster.pid` and start again.                                                                                                           |
| `db:deploy` or the app can't reach the database            | Terminal 1 must be running `npm run db:local`.                                                                                                                                                                                           |
| The app says `AUTH_SECRET` is missing, or login loops back | Check step 3: `AUTH_SECRET` in `.env` must have a value. Restart `npm run dev` after editing `.env`.                                                                                                                                     |
| Port 3000 in use                                           | Stop the other app, or run `npm run dev -- -p 3001` and set `AUTH_URL="http://localhost:3001"` in `.env`.                                                                                                                                |
| Forgot your local password                                 | Register a new local account (there's no limit locally), or reset your local data (below).                                                                                                                                               |
| Something is badly broken                                  | Reset your local data (below).                                                                                                                                                                                                           |

**Resetting your local data** (deletes every local account and all progress): stop both
terminals, delete the `.local/postgres` folder (PowerShell
`Remove-Item -Recurse -Force .local\postgres`), then start `npm run db:local` again and run
`npm run db:deploy` and `npm run db:seed`.

## 8. Automatic check (optional)

With the app running on http://localhost:3000, this plays a new learner from start to finish (a
synthetic `@example.test` account in your local database):

```powershell
npx playwright install chromium
```

```powershell
$env:LOCAL_CHECK_PHASE="1"; npm run test:local-install
```

Restart both terminals, then:

```powershell
$env:LOCAL_CHECK_PHASE="2"; npm run test:local-install
```

Both should pass. Phase 2 checks that the progress from phase 1 survived the restart.
