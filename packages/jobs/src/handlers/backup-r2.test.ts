/**
 * Runs the backup against the E2E fake R2 (real S3 calls through Bun's
 * S3Client) with an in-memory tombstone store.
 *
 * Ways the backup could fail, each covered below:
 * - Objects outside the app's prefix, or abandoned `tmp/` uploads, get copied.
 * - A listing past its first page is missed, so later objects are never copied.
 * - Unchanged objects are copied again every night.
 * - An object overwritten at the source is not copied again, or the copy
 *   replaces the only good version without keeping the old one.
 * - An object deleted at the source loses its backup at once (nothing to
 *   restore), or keeps it forever (erased people's files stay).
 * - An object that comes back is still deleted from the backup later.
 * - One failed object aborts the run, or a failure goes unreported.
 * - A wrong prefix or bucket lists nothing and the backup is pruned away.
 */
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  mock,
} from "bun:test";

import { S3Client } from "bun";

mock.module("@pi-dash/db", () => ({ db: {} }));
mock.module("@pi-dash/env/server", () => ({
  env: { R2_KEY_PREFIX: "app" },
}));
mock.module("evlog", () => ({
  createRequestLogger: () => ({
    emit: mock(),
    error: mock(),
    set: mock(),
    warn: mock(),
  }),
}));

const { backupR2 } = await import("./backup-r2");

const DAY = 24 * 60 * 60 * 1000;
const port = 40_000 + Math.floor(Math.random() * 20_000);
const endpoint = `http://127.0.0.1:${port}`;
const fakeR2Path = new URL("../../../e2e/fake-r2.ts", import.meta.url).pathname;

let server: ReturnType<typeof Bun.spawn>;
let run = 0;
let source: S3Client;
let backup: S3Client;
let tombstones: Map<string, Date>;
let now: Date;

const client = (bucket: string, accessKeyId: string) =>
  new S3Client({ accessKeyId, bucket, endpoint, secretAccessKey: "secret" });

const deps = (overrides: { backup?: S3Client } = {}) => ({
  backup: overrides.backup ?? backup,
  now: () => now,
  source,
  tombstones: {
    add: async (keys: string[], missingSince: Date) => {
      for (const key of keys) {
        tombstones.set(key, missingSince);
      }
    },
    list: async () =>
      [...tombstones].map(([key, missingSince]) => ({ key, missingSince })),
    remove: async (keys: string[]) => {
      for (const key of keys) {
        tombstones.delete(key);
      }
    },
  },
});

const backupKeys = async () =>
  ((await backup.list({ maxKeys: 1000 })).contents ?? []).map((o) => o.key);

beforeAll(async () => {
  server = Bun.spawn(["bun", fakeR2Path], {
    env: { ...process.env, E2E_R2_PORT: String(port) },
    stdout: "ignore",
  });
  for (let attempt = 0; attempt < 50; attempt++) {
    const ok = await fetch(`${endpoint}/health`).then(
      (r) => r.ok,
      () => false
    );
    if (ok) {
      return;
    }
    await Bun.sleep(100);
  }
  throw new Error("fake R2 did not start");
});

afterAll(() => {
  server.kill();
});

beforeEach(() => {
  // Fresh buckets per test; the fake keeps objects for its lifetime.
  run += 1;
  source = client(`source-${run}`, "app-token");
  backup = client(`backup-${run}`, "backup-token");
  tombstones = new Map();
  now = new Date("2026-12-01T20:00:00Z");
});

describe("backupR2", () => {
  it("copies new objects under the prefix, keeping their type, and leaves out tmp/ and other prefixes", async () => {
    await source.write("app/attachments/r1/a.pdf", "pdf-bytes", {
      type: "application/pdf",
    });
    await source.write("app/photos/e1/p.jpg", "jpg-bytes", {
      type: "image/jpeg",
    });
    await source.write("app/attachments/tmp/u1/upload.pdf", "abandoned");
    await source.write("app-old/attachments/x.pdf", "other prefix");
    await source.write("other/y.pdf", "outside");

    const result = await backupR2(deps());

    expect(result).toMatchObject({ copied: 2, failed: 0, skipped: 0 });
    expect(await backupKeys()).toEqual([
      "app/attachments/r1/a.pdf",
      "app/photos/e1/p.jpg",
    ]);
    expect(await backup.file("app/attachments/r1/a.pdf").text()).toBe(
      "pdf-bytes"
    );
    expect((await backup.file("app/photos/e1/p.jpg").stat()).type).toBe(
      "image/jpeg"
    );
  });

  it("follows the listing past its first page", async () => {
    const keys = Array.from(
      { length: 1001 },
      (_, i) => `app/photos/e1/${String(i).padStart(4, "0")}.jpg`
    );
    await Promise.all(keys.map((key) => source.write(key, "x")));

    const result = await backupR2(deps());

    expect(result).toMatchObject({ copied: 1001, failed: 0 });
    const last = await backup.list({ startAfter: keys[999] });
    expect(last.contents?.map((o) => o.key)).toEqual(keys.slice(1000));
  });

  it("skips unchanged objects on the next run", async () => {
    await source.write("app/attachments/r1/a.pdf", "pdf-bytes");
    await backupR2(deps());
    const before = await backup.file("app/attachments/r1/a.pdf").stat();

    const result = await backupR2(deps());

    expect(result).toMatchObject({ copied: 0, skipped: 1 });
    const after = await backup.file("app/attachments/r1/a.pdf").stat();
    expect(after.lastModified).toEqual(before.lastModified);
  });

  it("copies an overwritten object again and keeps the old copy under .replaced/", async () => {
    await source.write("app/receipts/r1.pdf", "first");
    await backupR2(deps());
    await Bun.sleep(5);
    // Same size, so only the modified time shows the change.
    await source.write("app/receipts/r1.pdf", "again");

    const result = await backupR2(deps());

    expect(result).toMatchObject({ copied: 1, replaced: 1, skipped: 0 });
    expect(await backup.file("app/receipts/r1.pdf").text()).toBe("again");
    const archived = `app/.replaced/receipts/r1.pdf/${now.toISOString()}`;
    expect(await backup.file(archived).text()).toBe("first");
  });

  it("keeps the copy of a deleted object for 30 days after first noticing, then deletes it", async () => {
    await source.write("app/attachments/r1/gone.pdf", "gone");
    await source.write("app/attachments/r1/kept.pdf", "kept");
    await backupR2(deps());
    await source.delete("app/attachments/r1/gone.pdf");

    const first = await backupR2(deps());
    expect(first).toMatchObject({ pruned: 0, tombstoned: 1 });
    expect(tombstones.get("app/attachments/r1/gone.pdf")).toEqual(now);
    const noticed = now;

    now = new Date(noticed.getTime() + 30 * DAY - 1);
    const early = await backupR2(deps());
    expect(early).toMatchObject({ pruned: 0, tombstoned: 0 });
    expect(tombstones.get("app/attachments/r1/gone.pdf")).toEqual(noticed);
    expect(await backupKeys()).toContain("app/attachments/r1/gone.pdf");

    now = new Date(noticed.getTime() + 30 * DAY);
    const due = await backupR2(deps());
    expect(due).toMatchObject({ pruned: 1 });
    expect(await backupKeys()).toEqual(["app/attachments/r1/kept.pdf"]);
    expect(tombstones.size).toBe(0);
  });

  it("clears the record of an object that comes back", async () => {
    await source.write("app/attachments/r1/a.pdf", "a");
    await source.write("app/attachments/r1/b.pdf", "b");
    await backupR2(deps());
    await source.delete("app/attachments/r1/a.pdf");
    await backupR2(deps());
    expect(tombstones.has("app/attachments/r1/a.pdf")).toBe(true);

    await source.write("app/attachments/r1/a.pdf", "a");
    const result = await backupR2(deps());

    expect(result).toMatchObject({ cleared: 1 });
    expect(tombstones.size).toBe(0);
    now = new Date(now.getTime() + 60 * DAY);
    await backupR2(deps());
    expect(await backupKeys()).toContain("app/attachments/r1/a.pdf");
    expect(tombstones.has("app/attachments/r1/a.pdf")).toBe(false);
  });

  it("copies the rest when one object fails, then fails the run", async () => {
    await source.write("app/attachments/r1/a.pdf", "a");
    await source.write("app/attachments/r1/bad.pdf", "bad");
    await source.write("app/attachments/r1/c.pdf", "c");
    const failing = new Proxy(backup, {
      get(target, property) {
        if (property === "write") {
          return (key: string, ...rest: unknown[]) =>
            key.endsWith("bad.pdf")
              ? Promise.reject(new Error("upload failed"))
              : target.write(key, ...(rest as [Blob]));
        }
        const value = Reflect.get(target, property);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });

    await expect(backupR2(deps({ backup: failing }))).rejects.toThrow(
      "1 object"
    );

    expect(await backupKeys()).toEqual([
      "app/attachments/r1/a.pdf",
      "app/attachments/r1/c.pdf",
    ]);
  });

  it("refuses to run when the source lists nothing but the backup has objects", async () => {
    await backup.write("app/attachments/r1/a.pdf", "a");

    await expect(backupR2(deps())).rejects.toThrow("source lists nothing");

    expect(tombstones.size).toBe(0);
  });
});
