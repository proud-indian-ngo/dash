import { db } from "@pi-dash/db";
import { r2BackupTombstone } from "@pi-dash/db/schema/private/r2-backup";
import { env } from "@pi-dash/env/server";
import { S3Client } from "bun";
import { inArray } from "drizzle-orm";
import { createRequestLogger } from "evlog";
import { uuidv7 } from "uuidv7";

import { r2Credentials } from "./r2";

/** How long a backup copy outlives its object at the source. */
const PRUNE_AFTER_MS = 30 * 24 * 60 * 60 * 1000;
const COPY_CONCURRENCY = 4;
const LOGGED_FAILURES = 20;

interface ListedObject {
  lastModified: Date;
  size: number;
}

interface Tombstone {
  key: string;
  missingSince: Date;
}

export interface BackupR2Deps {
  backup: S3Client;
  now: () => Date;
  source: S3Client;
  tombstones: {
    add: (keys: string[], missingSince: Date) => Promise<void>;
    list: () => Promise<Tombstone[]>;
    remove: (keys: string[]) => Promise<void>;
  };
}

/** Abandoned uploads sit under `<prefix>/<surface>/tmp/` until a lifecycle rule expires them. */
const isTemporaryUpload = (relativeKey: string) =>
  relativeKey.split("/")[1] === "tmp";

async function listObjects(
  client: S3Client,
  prefix: string
): Promise<Map<string, ListedObject>> {
  const objects = new Map<string, ListedObject>();
  let startAfter: string | undefined;
  for (;;) {
    const page = await client.list({ maxKeys: 1000, prefix, startAfter });
    const contents = page.contents ?? [];
    for (const object of contents) {
      if (!isTemporaryUpload(object.key.slice(prefix.length))) {
        objects.set(object.key, {
          lastModified: new Date(object.lastModified as unknown as string),
          size: object.size ?? 0,
        });
      }
    }
    startAfter = contents.at(-1)?.key;
    if (!(page.isTruncated && startAfter)) {
      return objects;
    }
  }
}

/** Streams the object through this process: the two tokens can't see each other's bucket. */
async function copyObject(
  from: S3Client,
  fromKey: string,
  to: S3Client,
  toKey: string
) {
  const file = from.file(fromKey);
  const { type } = await file.stat();
  await to.write(toKey, file, { type });
}

async function eachWithConcurrency<T>(
  items: T[],
  run: (item: T) => Promise<void>
) {
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const item = items[next] as T;
      next += 1;
      await run(item);
    }
  };
  await Promise.all(Array.from({ length: COPY_CONCURRENCY }, worker));
}

/**
 * Copies new and changed objects under the app's key prefix to the backup
 * bucket. A changed object's previous copy moves to `<prefix>/.replaced/`
 * first. A backup key the source no longer has (a deleted object, or a
 * replaced copy) is recorded when first noticed and deleted 30 days later.
 * One object's failure doesn't stop the others; the run fails at the end.
 */
export async function backupR2(deps: BackupR2Deps) {
  const log = createRequestLogger({ method: "JOB", path: "backup-r2" });
  const prefix = `${env.R2_KEY_PREFIX}/`;
  const now = deps.now();

  const [source, backup, tombstones] = await Promise.all([
    listObjects(deps.source, prefix),
    listObjects(deps.backup, prefix),
    deps.tombstones.list(),
  ]);
  log.set({ backupCount: backup.size, sourceCount: source.size });
  if (source.size === 0 && backup.size > 0) {
    // A wrong prefix or bucket would otherwise tombstone the whole backup.
    const error = new Error(
      "R2 backup: the source lists nothing under the prefix but the backup has objects"
    );
    log.error(error);
    log.emit();
    throw error;
  }

  const failures: { error: string; key: string }[] = [];
  const fail = (key: string, error: unknown) =>
    failures.push({
      error: error instanceof Error ? error.message : String(error),
      key,
    });
  let copied = 0;
  let replaced = 0;
  let skipped = 0;
  const toCopy: { changed: boolean; key: string }[] = [];
  for (const [key, object] of source) {
    const copy = backup.get(key);
    if (!copy) {
      toCopy.push({ changed: false, key });
    } else if (
      copy.size !== object.size ||
      object.lastModified > copy.lastModified
    ) {
      toCopy.push({ changed: true, key });
    } else {
      skipped += 1;
    }
  }

  await eachWithConcurrency(toCopy, async ({ changed, key }) => {
    try {
      if (changed) {
        const archived = `${prefix}.replaced/${key.slice(prefix.length)}/${now.toISOString()}`;
        await copyObject(deps.backup, key, deps.backup, archived);
        replaced += 1;
      }
      await copyObject(deps.source, key, deps.backup, key);
      copied += 1;
    } catch (error) {
      fail(key, error);
    }
  });

  const noticedAt = new Map(tombstones.map((t) => [t.key, t.missingSince]));
  const toTombstone: string[] = [];
  const toPrune: string[] = [];
  for (const key of backup.keys()) {
    if (source.has(key)) {
      continue;
    }
    const since = noticedAt.get(key);
    if (!since) {
      toTombstone.push(key);
    } else if (now.getTime() - since.getTime() >= PRUNE_AFTER_MS) {
      toPrune.push(key);
    }
  }
  // Back at the source, or gone from the backup some other way.
  const toClear = tombstones
    .map((t) => t.key)
    .filter((key) => source.has(key) || !backup.has(key));

  const pruned: string[] = [];
  await eachWithConcurrency(toPrune, async (key) => {
    try {
      await deps.backup.delete(key);
      pruned.push(key);
    } catch (error) {
      fail(key, error);
    }
  });

  if (toTombstone.length > 0) {
    await deps.tombstones.add(toTombstone, now);
  }
  if (toClear.length + pruned.length > 0) {
    await deps.tombstones.remove([...toClear, ...pruned]);
  }

  const result = {
    cleared: toClear.length,
    copied,
    failed: failures.length,
    pruned: pruned.length,
    replaced,
    skipped,
    tombstoned: toTombstone.length,
  };
  log.set({ ...result, failures: failures.slice(0, LOGGED_FAILURES) });
  if (failures.length > 0) {
    const error = new Error(
      `R2 backup: ${failures.length} object(s) failed to copy or delete`
    );
    log.error(error);
    log.emit();
    throw error;
  }
  log.set({ event: "backup_complete" });
  log.emit();
  return result;
}

/** Keeps each statement well under PostgreSQL's 65,535 bind parameters. */
function chunks(keys: string[]): string[][] {
  const size = 1000;
  return Array.from({ length: Math.ceil(keys.length / size) }, (_, i) =>
    keys.slice(i * size, (i + 1) * size)
  );
}

/** Null when the backup bucket isn't configured. */
function defaultDeps(): BackupR2Deps | null {
  if (
    !(
      env.R2_BACKUP_BUCKET_NAME &&
      env.R2_BACKUP_ACCESS_KEY &&
      env.R2_BACKUP_SECRET_ACCESS_KEY
    )
  ) {
    return null;
  }
  const source = r2Credentials();
  return {
    backup: new S3Client({
      accessKeyId: env.R2_BACKUP_ACCESS_KEY,
      bucket: env.R2_BACKUP_BUCKET_NAME,
      endpoint: source.endpoint,
      secretAccessKey: env.R2_BACKUP_SECRET_ACCESS_KEY,
    }),
    now: () => new Date(),
    source: new S3Client(source),
    tombstones: {
      add: async (keys, missingSince) => {
        for (const chunk of chunks(keys)) {
          await db
            .insert(r2BackupTombstone)
            .values(chunk.map((key) => ({ id: uuidv7(), key, missingSince })))
            .onConflictDoNothing({ target: r2BackupTombstone.key });
        }
      },
      list: () =>
        db
          .select({
            key: r2BackupTombstone.key,
            missingSince: r2BackupTombstone.missingSince,
          })
          .from(r2BackupTombstone),
      remove: async (keys) => {
        for (const chunk of chunks(keys)) {
          await db
            .delete(r2BackupTombstone)
            .where(inArray(r2BackupTombstone.key, chunk));
        }
      },
    },
  };
}

export async function handleBackupR2() {
  const deps = defaultDeps();
  if (!deps) {
    const log = createRequestLogger({ method: "JOB", path: "backup-r2" });
    log.set({ event: "backup_not_configured" });
    log.emit();
    return { configured: false };
  }
  return await backupR2(deps);
}
