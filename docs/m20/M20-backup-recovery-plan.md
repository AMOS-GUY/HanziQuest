# M20 Gate 4: backup and recovery

## What is verified today, with evidence

| Check                                                                                                                                    | Where                                                                                    | Result                                                                                           |
| ---------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Backup of every table (one ordered cursor per table, D-078), restore and verify, on disposable local databases                           | `npm run drill:backup`; local `ci:local` steps 13a–13d and 16                            | **PASS** (`7103c01`)                                                                             |
| Encrypted round trip with `age`: encrypt then decrypt is identical; the ciphertext isn't plain or gzip; a different key can't decrypt it | GitHub CI `verify` → "Backup drill (restore, tampering, encryption)" on `main` `7103c01` | **PASS** (log: "encrypt → decrypt gives the identical file", "a different key can't decrypt it") |
| Corrupted or tampered backups and erasure ledgers are rejected                                                                           | the same drill                                                                           | **PASS**                                                                                         |
| The M18 backfill keeps existing records (migration drill step 2b)                                                                        | `drill:migrations`, local and CI                                                         | **PASS**                                                                                         |
| `age` locally                                                                                                                            | —                                                                                        | **BLOCKED** (not installed); the encryption part runs in GitHub CI only                          |
| `backup.yml` against a real hosted database                                                                                              | —                                                                                        | **NOT RUN**: 0 runs, and no staging exists                                                       |
| A restore from a real off-site artifact                                                                                                  | —                                                                                        | **NOT RUN**                                                                                      |

The drills use synthetic data on disposable local or runner databases. **No** production or
hosted database was touched.

## Plan to close the gap

This runs after the first staging deploy, which needs owner approval. Every step uses staging and
synthetic data.

1. **Staging backup:** dispatch `backup.yml` with `environment=staging` and approve it.
   - **Expected:** the run restores into the runner's disposable PostgreSQL 17 and verifies row
     counts and checksums _before_ keeping the artifact.
   - **Expected:** only the `.age` file is stored, with 30-day retention.
2. **Backup verification:** check the run log's verification summary and the artifact name.
   Record both in `DATABASE_BACKUP.md` → "Drill log".
3. **Restore into an isolated database:**
   1. Download the artifact.
   2. `age -d -i hanziquest-staging-backup.key …`
   3. `createdb hanziquest_drill`, or a new Neon branch of the **staging** project.
   4. `prisma migrate deploy` at the backup's release.
   5. `npm run db:restore -- --in … --target <drill URL>`.
   6. `npm run db:verify -- --backup … --target <drill URL>`.

   `db:restore` refuses a non-empty target, and restores stay gated until the erasure ledger is
   applied (D-061, D-062).

4. **Integrity:** `db:verify` row counts and checksums. Then start the app against the drill
   database (`next start`) and run `npm run smoke`.
5. **`DeploymentMarker`:**
   - the restored database carries `staging`;
   - started with `APP_ENV=production`, readiness must be **503** (mismatch). That's the
     isolation proof.
6. **Keys:**
   - the private key comes from the owner's offline copy, and Claude never handles it;
   - confirm the production key is a different pair.
7. **Failure handling:**
   - a wrong key, a truncated file or a tampered ledger must each be refused. The drill already
     covers these on synthetic data; repeat one on the real artifact.
8. **Cleanup:**
   - drop the drill database, or delete the Neon branch;
   - delete the decrypted file;
   - record the duration (RTO) and restore point (RPO) in the drill log.
9. **Retention:** confirm the 30-day artifact retention. Decide whether to enable the weekly
   schedule afterwards (owner; a scheduled run targets **production**, so enable it only once
   production exists).

**Destructive steps** (dropping the drill database) affect a disposable target only, and still
need the owner's go-ahead at the time.

## Gate 4 status

**Partly verified: BLOCKED on staging.**

- **Verified:** the mechanics: backup, restore, verify, encryption and tamper refusal, on
  synthetic data.
- **Not verified:** a real backup and recovery against hosted infrastructure. That needs Gate 8
  approval.
