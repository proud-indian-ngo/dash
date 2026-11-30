import { applyRetention } from "@pi-dash/db/queries/retention";
import { createRequestLogger } from "evlog";
import type { Job } from "pg-boss";

export async function handleApplyRetention(_jobs: Job[]): Promise<void> {
  const log = createRequestLogger({ method: "JOB", path: "apply-retention" });
  log.set({ event: "retention_applied", ...(await applyRetention()) });
  log.emit();
}
