import {
  COLLECTION_PURPOSE,
  MANUAL_COLLECTION_NOTE,
  type DirectoryRole,
  directoryRoleValues,
  GIVE_INDIA_PARTY_ID,
  type ForeignSourceAssessment,
  type PartyFillField,
  type PartyIdType,
} from "@pi-dash/shared/constants";
import { visibleTail } from "@pi-dash/shared/encrypted-values";
import { and, eq, exists, inArray, notInArray, or, sql } from "drizzle-orm";
import { uuidv7 } from "uuidv7";

import { db } from "..";
import { revealSecret, encryptSecret, hasEncryptionKey } from "../encryption";
import { partyIdNumberContext } from "../encryption-contexts";
import {
  buildFillSave,
  fillValuesPresent,
  PartyConflictError,
  type PartyFillValues,
  partyDetailGaps,
  resolveAssessedOn,
  resolveSaveMode,
  resolveSecret,
  type SavePartyInput,
} from "../party-save-rules";
import { user } from "../schema/auth";
import { project } from "../schema/finance-dimensions";
import { grantAgreement } from "../schema/grant";
import { contribution } from "../schema/income";
import { ledgerEntry } from "../schema/ledger";
import { party, partyRole } from "../schema/party";
import { donationFilingRow } from "../schema/private/donation-filings";
import { collectionEvent } from "../schema/private/imports";
import {
  partyBankAccount,
  partyPrivate,
} from "../schema/private/party-private";
import { contributionReceiptSnapshot } from "../schema/private/receipts";
import { vendor } from "../schema/vendor";

export {
  fillValuesPresent,
  PartyConflictError,
  type PartyFillValues,
  partyDetailGaps,
  type SavePartyInput,
};

/** Associated data binding an encrypted identifier to its party. */
export { partyIdNumberContext };

/** What the directory may show: contact details and a masked identifier. */
export interface PartyPrivateView {
  addressLine1: string | null;
  addressLine2: string | null;
  assessedOn: string | null;
  assessmentNote: string | null;
  city: string | null;
  country: string;
  email: string | null;
  foreignSourceAssessment: ForeignSourceAssessment;
  /** Whether an identifier is stored at all; the tail may still be hidden for short values. */
  hasIdNumber: boolean;
  idNumberLast4: string | null;
  idType: PartyIdType;
  nationality: string | null;
  partyId: string;
  phone: string | null;
  pincode: string | null;
  state: string | null;
  updatedAt: number;
}

function toView(row: typeof partyPrivate.$inferSelect): PartyPrivateView {
  return {
    addressLine1: row.addressLine1,
    addressLine2: row.addressLine2,
    assessedOn: row.assessedOn,
    assessmentNote: row.assessmentNote,
    city: row.city,
    country: row.country,
    email: row.email,
    foreignSourceAssessment: row.foreignSourceAssessment,
    hasIdNumber: row.idNumberEncrypted !== null,
    idNumberLast4: row.idNumberLast4,
    idType: row.idType,
    nationality: row.nationality,
    partyId: row.partyId,
    phone: row.phone,
    pincode: row.pincode,
    state: row.state,
    updatedAt: row.updatedAt.getTime(),
  };
}

export async function getPartyPrivate(
  partyId: string
): Promise<PartyPrivateView | null> {
  const [row] = await db
    .select()
    .from(partyPrivate)
    .where(eq(partyPrivate.partyId, partyId))
    .limit(1);
  return row ? toView(row) : null;
}

/**
 * `getPartyPrivate` scoped to the donor directory: null unless the party holds
 * an active directory role, the same scope as the Zero party queries, so a
 * vendor-only party's details stay behind the vendor access rules.
 */
export async function getDirectoryPartyPrivate(
  partyId: string
): Promise<PartyPrivateView | null> {
  const [row] = await db
    .select()
    .from(partyPrivate)
    .where(
      and(
        eq(partyPrivate.partyId, partyId),
        exists(
          db
            .select({ id: partyRole.id })
            .from(partyRole)
            .where(
              and(
                eq(partyRole.partyId, partyPrivate.partyId),
                eq(partyRole.active, true),
                inArray(partyRole.role, [...directoryRoleValues])
              )
            )
        )
      )
    )
    .limit(1);
  return row ? toView(row) : null;
}

/** The decrypted identifier, for holders of finance.view_sensitive only. */
export async function revealPartyIdNumber(
  partyId: string
): Promise<string | null> {
  const [row] = await db
    .select({ encrypted: partyPrivate.idNumberEncrypted })
    .from(partyPrivate)
    .where(eq(partyPrivate.partyId, partyId))
    .limit(1);
  return row?.encrypted
    ? revealSecret(row.encrypted, partyIdNumberContext(partyId))
    : null;
}

/** Calendar day in India, where the trust keeps its books. */
function istToday(now: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    day: "2-digit",
    month: "2-digit",
    timeZone: "Asia/Kolkata",
    year: "numeric",
  }).format(now);
}

export interface SavePartyResult {
  /** True when this save removed a stored identifier. */
  clearedIdentifier: boolean;
  created: boolean;
  partyId: string;
  view: PartyPrivateView;
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Serialises saves of one party ID for the rest of the transaction. Taken
 * before any row lock, so a resent create waits for the first and then
 * resolves as a retry instead of failing on the primary key.
 */
export async function lockPartyId(tx: Tx, partyId: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${partyId}))`);
}

export const nullIfBlank = (value: string): string | null =>
  value.trim() === "" ? null : value.trim();

/**
 * Create or update a party, its directory roles and its private details in one
 * transaction, so a failed step never leaves a half-saved donor. The party and
 * private rows are locked while the version checks run, so two editors cannot
 * both pass them. Private values never leave this module except through
 * `revealPartyIdNumber`.
 *
 * An update must target a party the directory lists, one with an active
 * directory role. A vendor or other party without one belongs to its own
 * workflow and permission, so the donor form can't rewrite its name, contact
 * details or identifier, nor read them back through the returned view, which
 * `getDirectoryPartyPrivate` would refuse. The check runs under the party's
 * lock, which every writer that removes roles also takes.
 *
 * A party created here gets a `manual_entry` collection event; imports
 * record their own per batch.
 */
export async function saveParty(
  input: SavePartyInput,
  actorId: string
): Promise<SavePartyResult> {
  return await db.transaction(async (tx) => {
    if (input.mode === "update") {
      await lockPartyId(tx, input.id);
      const [directoryRole] = await tx
        .select({ id: partyRole.id })
        .from(partyRole)
        .where(
          and(
            eq(partyRole.partyId, input.id),
            eq(partyRole.active, true),
            inArray(partyRole.role, [...directoryRoleValues])
          )
        )
        .limit(1);
      if (!directoryRole) {
        throw new Error("Party not found");
      }
    }
    const result = await savePartyInTransaction(tx, input, actorId);
    // A retried create returns the first attempt's result, so check before
    // recording; the party lock from savePartyInTransaction is still held.
    if (input.mode === "create") {
      const [recorded] = await tx
        .select({ id: collectionEvent.id })
        .from(collectionEvent)
        .where(eq(collectionEvent.partyId, input.id))
        .limit(1);
      if (!recorded) {
        await tx.insert(collectionEvent).values({
          channel: "manual_entry",
          createdBy: actorId,
          evidenceNote: MANUAL_COLLECTION_NOTE,
          id: uuidv7(),
          noticeVersion: null,
          occurredAt: new Date(),
          partyId: input.id,
          processingBasis: "voluntary_provision_7a",
          purpose: COLLECTION_PURPOSE,
        });
      }
    }
    return result;
  });
}

/**
 * `saveParty` inside a caller's transaction, so a CSV import creates its new
 * donors through the same validation and encryption and rolls them back
 * with the rest of the run. `actorId` is null when the system saves (a
 * Razorpay payment imported on arrival).
 */
export async function savePartyInTransaction(
  tx: Tx,
  input: SavePartyInput,
  actorId: string | null
): Promise<SavePartyResult> {
  const now = new Date();
  const today = istToday(now);
  const partyId = input.id;

  await lockPartyId(tx, partyId);
  const [existingParty] = await tx
    .select()
    .from(party)
    .where(eq(party.id, partyId))
    .limit(1)
    .for("update");
  const [existingPrivate] = await tx
    .select()
    .from(partyPrivate)
    .where(eq(partyPrivate.partyId, partyId))
    .limit(1)
    .for("update");
  const mode = resolveSaveMode(
    {
      actorId,
      expectedPartyUpdatedAt: input.expectedPartyUpdatedAt,
      expectedUpdatedAt: input.expectedUpdatedAt,
      mode: input.mode,
    },
    existingParty ?? null,
    existingPrivate ?? null
  );
  if (mode.kind === "retry") {
    if (!existingPrivate) {
      throw new Error("Party details could not be saved");
    }
    return {
      clearedIdentifier: false,
      created: true,
      partyId,
      view: toView(existingPrivate),
    };
  }

  const identity = {
    displayName: input.displayName.trim(),
    kind: input.kind,
    legalName: nullIfBlank(input.legalName),
    ...(input.taxCertificateOptOut === undefined
      ? {}
      : { taxCertificateOptOut: input.taxCertificateOptOut }),
  };
  if (mode.kind === "update") {
    await tx
      .update(party)
      .set({ ...identity, updatedAt: now })
      .where(eq(party.id, partyId));
    // A party that is also a vendor keeps its supplier name in step.
    await tx
      .update(vendor)
      .set({ name: identity.displayName, updatedAt: now })
      .where(eq(vendor.id, partyId));
  } else {
    await tx.insert(party).values({
      ...identity,
      createdAt: now,
      createdBy: actorId,
      id: partyId,
      updatedAt: now,
    });
  }

  const wanted = new Set<DirectoryRole>(input.roles);
  const currentRoles = await tx
    .select()
    .from(partyRole)
    .where(
      and(
        eq(partyRole.partyId, partyId),
        inArray(partyRole.role, [...directoryRoleValues])
      )
    );
  const byRole = new Map(currentRoles.map((r) => [r.role, r]));
  for (const role of directoryRoleValues) {
    const current = byRole.get(role);
    const want = wanted.has(role);
    if (current && current.active !== want) {
      await tx
        .update(partyRole)
        .set({ active: want })
        .where(eq(partyRole.id, current.id));
    } else if (!current && want) {
      await tx.insert(partyRole).values({
        active: true,
        id: uuidv7(),
        partyId,
        role,
        since: now,
      });
    }
  }

  const secret = resolveSecret(input, existingPrivate ?? null, (plain) => {
    if (!hasEncryptionKey()) {
      throw new Error(
        "Identifiers cannot be stored right now; ask an administrator to configure encryption"
      );
    }
    return {
      encrypted: encryptSecret(plain, partyIdNumberContext(partyId)),
      last4: visibleTail(plain),
    };
  });
  const values = {
    addressLine1: nullIfBlank(input.addressLine1),
    addressLine2: nullIfBlank(input.addressLine2),
    assessedOn: resolveAssessedOn(
      input.foreignSourceAssessment,
      existingPrivate ?? null,
      today
    ),
    assessmentNote: nullIfBlank(input.assessmentNote),
    city: nullIfBlank(input.city),
    country: input.country.trim().toUpperCase() || "IN",
    email: nullIfBlank(input.email),
    foreignSourceAssessment: input.foreignSourceAssessment,
    idNumberEncrypted: secret.idNumberEncrypted,
    idNumberLast4: secret.idNumberLast4,
    idType: input.idType,
    nationality: nullIfBlank(input.nationality),
    phone: nullIfBlank(input.phone),
    pincode: nullIfBlank(input.pincode),
    state: nullIfBlank(input.state),
  };
  const [row] = await tx
    .insert(partyPrivate)
    .values({ ...values, partyId, updatedAt: now, updatedBy: actorId })
    .onConflictDoUpdate({
      set: { ...values, updatedAt: now, updatedBy: actorId },
      target: partyPrivate.partyId,
    })
    .returning();
  if (!row) {
    throw new Error("Party details could not be saved");
  }
  return {
    clearedIdentifier: secret.cleared,
    created: mode.kind === "create",
    partyId,
    view: toView(row),
  };
}

/**
 * Adds an imported row's details to an existing party only where the party
 * has none, through `savePartyInTransaction` with the rows' versions, so
 * identifiers are encrypted as in the donor form and nothing stored is
 * replaced. The address fills as a whole, never line by line. Returns the
 * fields filled; an empty list writes nothing.
 */
export async function fillMissingPartyDetails(
  tx: Tx,
  partyId: string,
  values: PartyFillValues,
  actorId: string | null,
  options: { canStoreIds: boolean }
): Promise<PartyFillField[]> {
  // Taken before reading, so the versions read here are the ones the save checks.
  await lockPartyId(tx, partyId);
  const [existingParty] = await tx
    .select()
    .from(party)
    .where(eq(party.id, partyId))
    .limit(1);
  if (!existingParty) {
    return [];
  }
  const [existing] = await tx
    .select()
    .from(partyPrivate)
    .where(eq(partyPrivate.partyId, partyId))
    .limit(1);
  const roles = await tx
    .select({ role: partyRole.role })
    .from(partyRole)
    .where(
      and(
        eq(partyRole.partyId, partyId),
        eq(partyRole.active, true),
        inArray(partyRole.role, [...directoryRoleValues])
      )
    );
  const save = buildFillSave(
    existingParty,
    existing ?? null,
    roles.map((r) => r.role as DirectoryRole),
    values,
    options
  );
  if (!save) {
    return [];
  }
  await savePartyInTransaction(tx, save.input, actorId);
  return save.fill;
}

/** What a delete removed: the whole party, or only its directory roles. */
export type DeleteDonorOutcome = "donor" | "party";

/**
 * Removes a donor. Refused while any gift names it as giver or platform, or a
 * project or grant names it as sponsor, intermediary or grantor. A party
 * that also holds a role from another workflow (a vendor, a volunteer) keeps
 * its party and private rows; only its directory roles go. Otherwise the
 * party goes with its private details and collection events, unless a login
 * or the books and donation records still point at it.
 */
export async function deleteDonor(
  partyId: string
): Promise<DeleteDonorOutcome> {
  return await db.transaction(
    async (tx) => await deleteDonorInTransaction(tx, partyId)
  );
}

/** `deleteDonor` inside a caller's transaction. Exported for the database tests. */
export async function deleteDonorInTransaction(
  tx: Tx,
  partyId: string
): Promise<DeleteDonorOutcome> {
  if (partyId === GIVE_INDIA_PARTY_ID) {
    throw new PartyConflictError(
      "GiveIndia is reference data and can't be deleted"
    );
  }
  await lockPartyId(tx, partyId);
  const [existing] = await tx
    .select({ id: party.id })
    .from(party)
    .where(eq(party.id, partyId))
    .limit(1)
    .for("update");
  if (!existing) {
    throw new Error("Donor not found");
  }
  const [gift] = await tx
    .select({ id: contribution.id })
    .from(contribution)
    .where(
      or(
        eq(contribution.partyId, partyId),
        eq(contribution.intermediaryPartyId, partyId)
      )
    )
    .limit(1);
  if (gift) {
    throw new PartyConflictError("Cannot delete a donor with gifts");
  }
  await assertNoDonorLinks(tx, partyId);
  const [otherRole] = await tx
    .select({ id: partyRole.id })
    .from(partyRole)
    .where(
      and(
        eq(partyRole.partyId, partyId),
        notInArray(partyRole.role, [...directoryRoleValues])
      )
    )
    .limit(1);
  if (otherRole) {
    await tx
      .delete(partyRole)
      .where(
        and(
          eq(partyRole.partyId, partyId),
          inArray(partyRole.role, [...directoryRoleValues])
        )
      );
    return "donor";
  }
  await assertDonorUnreferenced(tx, partyId);
  await tx.delete(collectionEvent).where(eq(collectionEvent.partyId, partyId));
  await tx
    .delete(partyBankAccount)
    .where(eq(partyBankAccount.partyId, partyId));
  await tx.delete(partyPrivate).where(eq(partyPrivate.partyId, partyId));
  await tx.delete(partyRole).where(eq(partyRole.partyId, partyId));
  await tx.delete(party).where(eq(party.id, partyId));
  return "party";
}

const first = async (query: Promise<unknown[]>) => (await query).length > 0;

/**
 * Projects and grants name the party as a donor (sponsor, intermediary,
 * grantor), so they block even a delete that keeps the party.
 */
async function assertNoDonorLinks(tx: Tx, partyId: string) {
  const linked =
    (await first(
      tx
        .select({ id: project.id })
        .from(project)
        .where(
          or(
            eq(project.sponsorPartyId, partyId),
            eq(project.intermediaryPartyId, partyId)
          )
        )
        .limit(1)
    )) ||
    (await first(
      tx
        .select({ id: grantAgreement.id })
        .from(grantAgreement)
        .where(eq(grantAgreement.partyId, partyId))
        .limit(1)
    ));
  if (linked) {
    throw new PartyConflictError(
      "This donor is linked to a project or grant; unlink it first"
    );
  }
}

/**
 * The other restricting foreign keys on a party, refused with a readable
 * message instead of a 23503 from Postgres.
 */
async function assertDonorUnreferenced(tx: Tx, partyId: string) {
  if (
    await first(
      tx
        .select({ id: user.id })
        .from(user)
        .where(eq(user.partyId, partyId))
        .limit(1)
    )
  ) {
    throw new PartyConflictError(
      "This donor is linked to a user; unlink it first"
    );
  }
  const recorded =
    (await first(
      tx
        .select({ id: ledgerEntry.id })
        .from(ledgerEntry)
        .where(eq(ledgerEntry.partyId, partyId))
        .limit(1)
    )) ||
    (await first(
      tx
        .select({ id: contributionReceiptSnapshot.receiptId })
        .from(contributionReceiptSnapshot)
        .where(eq(contributionReceiptSnapshot.partyId, partyId))
        .limit(1)
    )) ||
    (await first(
      tx
        .select({ id: donationFilingRow.id })
        .from(donationFilingRow)
        .where(eq(donationFilingRow.partyId, partyId))
        .limit(1)
    ));
  if (recorded) {
    throw new PartyConflictError(
      "The books, a receipt or a return hold this donor, so it can't be deleted"
    );
  }
}
