import { mkdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

/**
 * One Campaign runs at a time, so every Gift a Smile spec takes this lock
 * for the whole file, clears the tables and builds the season it needs.
 */

/** Longer than any Gift a Smile spec file runs; an older lock's holder died. */
const STALE_LOCK_MS = 600_000;

/** Takes the one-Campaign lock for a spec file. Returns the release. */
export async function lockGiftCampaign(
  baseURL: string | undefined
): Promise<() => Promise<void>> {
  const server = new URL(baseURL ?? "http://local").port;
  const lockDir = path.join(tmpdir(), `pi-dash-e2e-gift-campaign-${server}`);
  for (;;) {
    const taken = await mkdir(lockDir).then(
      () => true,
      () => false
    );
    if (taken) {
      break;
    }
    const held = await stat(lockDir).catch(() => null);
    if (held && Date.now() - held.mtimeMs > STALE_LOCK_MS) {
      await rm(lockDir, { force: true, recursive: true });
    } else {
      await sleep(250);
    }
  }
  return async () => {
    await rm(lockDir, { force: true, recursive: true });
  };
}
