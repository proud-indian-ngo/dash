# Backups and restore

Production PostgreSQL runs on Dokploy, which backs it up daily. The bucket, schedule, retention and last good run are on the Backups tab of the pi-dash database in Dokploy; check there, and use its Test button for a backup on demand. Dokploy's backup is a `pg_dump` of `POSTGRES_DB` (`pi-dash`), so it holds every schema in that database: `public`, `private`, `pgboss` and zero-cache's own state.

The database backup does not hold:

- Files in R2 (attachments, payment proof, vouchers, receipts, photos). See [Files in R2](#files-in-r2).
- The env. Keep `DATA_ENCRYPTION_KEY` outside the database backup; without it, PANs, bank numbers and donor IDs are unreadable and import hashes stop matching ([env-and-secrets.md](architecture/env-and-secrets.md)). Keep `BETTER_AUTH_SECRET`, `POSTGRES_PASSWORD`, `RAZORPAY_WEBHOOK_SECRET`, `ZERO_ADMIN_PASSWORD` and the other secrets with it.
- zero-cache's replica (`/data/zero.db` in the `zero_cache_data` volume).

To restore:

1. Stop `web` and `zero-cache`.
2. On the Backups tab choose Restore, pick the bucket and backup file, and enter database `pi-dash`. Dokploy runs `pg_restore --clean --if-exists`, replacing everything in that database.
3. Delete `/data/zero.db*` (or the `zero_cache_data` volume). Wiping the replica is always safe; zero-cache rebuilds it from Postgres and clients resync.
4. Start the stack. `migrate` applies any newer migrations, and the server re-applies the ledger guards (`ensureLedgerTriggers()`) on start.

After a restore:

- Work since the backup is gone and must be re-entered.
- pg-boss is back at the backup's state, so jobs queued then run again. Notifications sent since the backup may go out twice, because the send logs rolled back too.
- Files uploaded since the backup are no longer referenced. The monthly `cleanup-r2-orphans` job (1st, 04:00) deletes them, so re-attach or download them before then.
- Razorpay: run "Sync now" (last three days) or "Import past payments" in Settings → Integrations. Duplicates are skipped ([finance-income.md](architecture/finance-income.md)).
- Re-import give.do payouts and bank statements since the backup, then choose Books → Post pending.

Test a restore into a scratch database every quarter.

## Files in R2

The `backup-r2` job (daily, 01:30 IST) copies the app's bucket under `R2_KEY_PREFIX` to a second bucket, `R2_BACKUP_BUCKET_NAME`. It runs only with the three `R2_BACKUP_*` variables set; otherwise startup logs `r2_backup_not_configured`. Abandoned uploads under `<surface>/tmp/` are left out.

- Each run lists both buckets and copies an object that is missing from the backup, differs in size, or was modified after its backup copy. ETags are not compared: a streamed copy may upload in parts, and a multipart ETag never matches the source's.
- Before an overwritten object is copied again, its previous copy moves to `<prefix>/.replaced/<path>/<time of the run>`.
- A backup copy whose object is gone from the source (deleted, or a `.replaced/` copy) is deleted 30 days after the job first notices, so the last copy of a deleted or overwritten file can be restored for 30 days and an erased person's files leave the backup within 31. First-noticed times are in `private.r2_backup_tombstone`; an object that comes back clears its row.
- One object's failure doesn't stop the run, but the run then fails with the keys in its log. A failed run isn't retried; the next night catches up.
- The job refuses to run when the source lists nothing but the backup has objects, so a wrong prefix or bucket can't empty the backup.

The job streams each object through the app, reading with the app's token and writing with one scoped to the backup bucket. Server-side `CopyObject` would need one token for both buckets, and Bun's S3 client doesn't offer it. Keep the app's token scoped to its own bucket too, so a leaked app token can't delete the backup.

Set up in Cloudflare: create the backup bucket in the same account with no lifecycle rules (the job does the expiry), then an R2 API token with **Object Read & Write** on that bucket only.

To restore, use rclone with two remotes of `provider = Cloudflare`, `endpoint = https://<account>.r2.cloudflarestorage.com` and `no_check_bucket = true`: `backup` with the backup token and `app` with the app's. Then:

- One file: `rclone copyto backup:<backup-bucket>/<key> app:<bucket>/<key>`. For an earlier version, copy from `<prefix>/.replaced/<path>/<time>` instead.
- The whole bucket: `rclone copy backup:<backup-bucket>/<prefix> app:<bucket>/<prefix> --exclude "/.replaced/**" --ignore-existing`, which copies only what the app bucket is missing.

Restore within the 30 days. Restored objects are newer than their backup copies, so the next run copies each again and moves the old copy to `.replaced/`.
