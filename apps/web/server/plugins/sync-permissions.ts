import { ensureLedgerTriggers } from "@pi-dash/db/ledger/immutability";
import { ensureLedgerReferenceData } from "@pi-dash/db/ledger/reference-data";
import { ensureComplianceTemplates } from "@pi-dash/db/queries/compliance";
import { ensureGovernanceReferenceData } from "@pi-dash/db/queries/governance";
import {
  countLegacyPayouts,
  encryptLegacyPayouts,
} from "@pi-dash/db/queries/payouts";
import { ensureSafeguardingPolicy } from "@pi-dash/db/queries/policies";
import { syncPermissions } from "@pi-dash/db/sync-permissions";
import { createRequestLogger } from "evlog";
import { definePlugin } from "nitro";

/**
 * Encrypts payee account numbers and UPI IDs still in plain text, logging
 * the rows encrypted and left per table, never values. A later release drops
 * the plain-text columns once production logs show none left.
 */
async function encryptLegacyPayeeDetails() {
  const log = createRequestLogger({
    method: "SYSTEM",
    path: "plugin/encrypt-payee-details",
  });
  try {
    const encrypted = await encryptLegacyPayouts();
    log.set({
      action: "payee.encrypt_legacy",
      encrypted: encrypted ?? "skipped_no_key",
      remaining: await countLegacyPayouts(),
    });
  } catch (error) {
    log.error(error instanceof Error ? error : String(error));
  }
  log.emit();
}

export default definePlugin(async () => {
  await syncPermissions();
  // The books' Corpus Fund and account heads, and their append-only guards
  // in databases built without migrations; both idempotent.
  await ensureLedgerReferenceData();
  await ensureLedgerTriggers();
  // Deed version 1, the rules the governance register is checked against.
  await ensureGovernanceReferenceData();
  // The default compliance calendar, by key; edits are kept.
  await ensureComplianceTemplates();
  // The child-safeguarding policy; its versions are published in the app.
  await ensureSafeguardingPolicy();
  await encryptLegacyPayeeDetails();
});
