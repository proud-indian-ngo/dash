import { env } from "@pi-dash/env/server";
import { createRequestLogger } from "evlog";

import { createRepeatFilter, toBossError } from "./boss-error";
import {
  getBossInstance,
  getReadyPromise,
  setBossInstance,
  setReadyPromise,
} from "./boss-instance";
import { getJobDatabaseUrl } from "./database-url";
import { registerHandlers } from "./handlers/index";
import { registerSchedules } from "./schedules";

export async function startWorker(): Promise<void> {
  // Skip if already started (prevents duplicate pools on Vite SSR HMR re-evaluations).
  // IMPORTANT: Do not add any `await` between this guard and setReadyPromise() below —
  // the guard is safe because the code between them is synchronous (no yield points).
  if (getBossInstance() || getReadyPromise()) {
    return;
  }

  const log = createRequestLogger({ method: "SYSTEM", path: "jobs/startup" });

  const promise = (async () => {
    // Dynamic import to avoid Vite SSR CJS interop issues with pg-boss v12 ESM
    const { PgBoss } = await import("pg-boss");

    const boss = new PgBoss({
      application_name: "pi-dash-jobs",
      connectionString: getJobDatabaseUrl(env.DATABASE_URL),
      max: 10, // shared query pool — workers poll through this; keep low to leave room for Drizzle (20)
      migrate: true,
      schedule: true,
      schema: "pgboss",
      supervise: true,
    });

    // Repeats within a minute log as warnings, which Error Tracking skips.
    const isFirstReport = createRepeatFilter(60_000);
    boss.on("error", (value: unknown) => {
      const { error, queue, worker } = toBossError(value);
      const errLog = createRequestLogger({
        method: "SYSTEM",
        path: "jobs/error",
      });
      errLog.set({ queue, worker });
      if (isFirstReport(error.message)) {
        errLog.error(error);
      } else {
        errLog.warn(`Repeated pg-boss error: ${error.message}`);
      }
      errLog.emit();
    });

    // Vacuum, backlog, slow-query and handler-overrun alerts arrive here.
    boss.on("warning", (warning) => {
      const warnLog = createRequestLogger({
        method: "SYSTEM",
        path: "jobs/warning",
      });
      warnLog.set({ data: warning.data });
      warnLog.warn(warning.message);
      warnLog.emit();
    });

    await boss.start();
    setBossInstance(boss);
    log.set({ event: "pg_boss_started" });
    log.emit();

    // Register handlers and cron schedules after start
    await registerHandlers(boss);
    await registerSchedules(boss);
  })();

  setReadyPromise(promise);
  await promise;
}

export async function stopWorker(): Promise<void> {
  const boss = getBossInstance();
  if (boss) {
    const log = createRequestLogger({
      method: "SYSTEM",
      path: "jobs/shutdown",
    });
    await boss.stop({ graceful: true, timeout: 30_000 });
    log.set({ event: "pg_boss_stopped" });
    log.emit();
    setBossInstance(undefined);
    setReadyPromise(undefined);
  }
}
