import { db } from "@pi-dash/db";
import { loadWhatsAppGroupsAnswers } from "@pi-dash/db/queries/consent";
import { user } from "@pi-dash/db/schema/auth";
import { getUserIdsWithPermission } from "@pi-dash/notifications/helpers";
import { notifyWhatsAppScanResults } from "@pi-dash/notifications/send/reminders";
import {
  getGroupInfoByConfigKey,
  getGroupParticipants,
} from "@pi-dash/whatsapp/groups";
import { formatPhoneForWhatsApp } from "@pi-dash/whatsapp/phone";
import { and, eq, inArray, isNotNull, isNull, or } from "drizzle-orm";
import { createRequestLogger } from "evlog";
import type { Job } from "pg-boss";

import { enqueue, type ScanWhatsAppGroupsPayload } from "../enqueue";

const DAY_MS = 24 * 60 * 60 * 1000;
// New users get a month to join a group before the scan can deactivate them.
// From their second week, each scan reminds them; the first week is left to
// the invite sent at sign-up.
const NEW_USER_GRACE_MS = 30 * DAY_MS;
const REMINDER_AFTER_MS = 7 * DAY_MS;

interface GroupInfo {
  jid: string;
  members: string[];
  name: string;
}

async function fetchGroups(): Promise<GroupInfo[]> {
  const [orientationInfo, allVolunteersInfo] = await Promise.all([
    getGroupInfoByConfigKey("orientation_group_id"),
    getGroupInfoByConfigKey("all_volunteers_group_id"),
  ]);

  if (!(orientationInfo || allVolunteersInfo)) {
    return [];
  }

  const fetchResults = await Promise.all([
    orientationInfo ? getGroupParticipants(orientationInfo.jid) : [],
    allVolunteersInfo ? getGroupParticipants(allVolunteersInfo.jid) : [],
  ]);

  const groups: GroupInfo[] = [];
  if (orientationInfo) {
    groups.push({
      jid: orientationInfo.jid,
      members: fetchResults[0],
      name: orientationInfo.name,
    });
  }
  if (allVolunteersInfo) {
    groups.push({
      jid: allVolunteersInfo.jid,
      members: fetchResults[1],
      name: allVolunteersInfo.name,
    });
  }
  return groups;
}

function findUsersNotInGroups<T extends { phone: string | null }>(
  activeUsers: T[],
  groupPhones: Set<string>
): Array<T & { phone: string }> {
  const result: Array<T & { phone: string }> = [];
  for (const u of activeUsers) {
    if (!u.phone) {
      continue;
    }
    const normalized = formatPhoneForWhatsApp(u.phone);
    if (!groupPhones.has(normalized)) {
      result.push({ ...u, phone: u.phone });
    }
  }
  return result;
}

function findUnregisteredByGroup(
  groups: GroupInfo[],
  registeredPhones: Set<string>
): Array<{ groupName: string; phones: string[] }> {
  const result: Array<{ groupName: string; phones: string[] }> = [];
  for (const group of groups) {
    const unregistered = group.members.filter((p) => !registeredPhones.has(p));
    if (unregistered.length > 0) {
      result.push({ groupName: group.name, phones: unregistered });
    }
  }
  return result;
}

export async function handleScanWhatsAppGroups(
  _jobs: Job<ScanWhatsAppGroupsPayload>[]
): Promise<void> {
  const log = createRequestLogger({
    method: "JOB",
    path: "scan-whatsapp-groups",
  });

  const groups = await fetchGroups();

  if (groups.length === 0) {
    log.set({ event: "no_groups_configured" });
    log.emit();
    return;
  }

  const groupPhones = new Set<string>(groups.flatMap((g) => g.members));

  log.set({
    combinedUniqueCount: groupPhones.size,
    groups: groups.map((g) => ({ count: g.members.length, name: g.name })),
  });

  // Safety: abort if groups are configured but returned no participants
  // (likely an API failure — prevents mass deactivation)
  if (groupPhones.size === 0) {
    log.set({ event: "empty_participants_safety_abort" });
    log.emit();
    return;
  }

  const activeUsers = await db
    .select({
      createdAt: user.createdAt,
      id: user.id,
      name: user.name,
      phone: user.phone,
      role: user.role,
    })
    .from(user)
    .where(
      and(
        eq(user.isActive, true),
        eq(user.isOnWhatsapp, true),
        isNotNull(user.phone)
      )
    );

  const graceCutoff = new Date(Date.now() - NEW_USER_GRACE_MS);
  const reminderCutoff = new Date(Date.now() - REMINDER_AFTER_MS);
  // Someone who said no to WhatsApp groups is meant to be outside them, and
  // the month to join runs from the later of sign-up and their latest yes.
  const answers = await loadWhatsAppGroupsAnswers(activeUsers.map((u) => u.id));
  const expected = activeUsers.flatMap((u) => {
    const answer = answers.get(u.id);
    if (answer && !answer.granted) {
      return [];
    }
    const joinFrom =
      answer && answer.recordedAt > u.createdAt
        ? answer.recordedAt
        : u.createdAt;
    return [{ ...u, joinFrom }];
  });
  const notInGroups = findUsersNotInGroups(expected, groupPhones);
  const toDeactivate = notInGroups.filter((u) => u.joinFrom < graceCutoff);
  const toNudge = notInGroups.filter(
    (u) => u.joinFrom >= graceCutoff && u.joinFrom < reminderCutoff
  );

  // Reactivate inactive non-banned users who are present in the groups
  const inactiveUsers = await db
    .select({ id: user.id, name: user.name, phone: user.phone })
    .from(user)
    .where(
      and(
        eq(user.isActive, false),
        or(eq(user.banned, false), isNull(user.banned)),
        isNotNull(user.phone)
      )
    );

  const toReactivate: Array<{ id: string; name: string; phone: string }> = [];
  for (const u of inactiveUsers) {
    if (!u.phone) {
      continue;
    }
    const normalized = formatPhoneForWhatsApp(u.phone);
    if (groupPhones.has(normalized)) {
      toReactivate.push({ id: u.id, name: u.name, phone: u.phone });
    }
  }

  // Apply deactivations and reactivations in a single transaction
  if (toDeactivate.length > 0 || toReactivate.length > 0) {
    await db.transaction(async (tx) => {
      if (toDeactivate.length > 0) {
        await tx
          .update(user)
          .set({ isActive: false })
          .where(
            inArray(
              user.id,
              toDeactivate.map((u) => u.id)
            )
          );
      }
      if (toReactivate.length > 0) {
        await tx
          .update(user)
          .set({ isActive: true })
          .where(
            inArray(
              user.id,
              toReactivate.map((u) => u.id)
            )
          );
      }
    });
  }

  // Same job as sign-up, to the orientation or all-volunteers group by role,
  // but sending the join reminder. Settled so a failed enqueue doesn't hide
  // the admin report below.
  const nudges = await Promise.allSettled(
    toNudge.map((u) =>
      enqueue("whatsapp-manage-orientation", {
        isOriented: u.role !== "unoriented_volunteer",
        joinBy: new Date(
          u.joinFrom.getTime() + NEW_USER_GRACE_MS
        ).toISOString(),
        userId: u.id,
      })
    )
  );
  for (const nudge of nudges) {
    if (nudge.status === "rejected") {
      log.error(
        nudge.reason instanceof Error ? nudge.reason : String(nudge.reason)
      );
    }
  }

  // Build registeredPhones from already-fetched data
  const registeredPhones = new Set(
    [...activeUsers, ...inactiveUsers]
      .filter(
        (u): u is { id: string; name: string; phone: string } =>
          u.phone !== null
      )
      .map((u) => formatPhoneForWhatsApp(u.phone))
  );

  const unregisteredByGroup = findUnregisteredByGroup(groups, registeredPhones);
  const totalUnregistered = unregisteredByGroup.reduce(
    (sum, g) => sum + g.phones.length,
    0
  );

  log.set({
    deactivatedCount: toDeactivate.length,
    nudgedCount: toNudge.length,
    reactivatedCount: toReactivate.length,
    unregisteredCount: totalUnregistered,
  });

  const hasChanges =
    toDeactivate.length > 0 || toReactivate.length > 0 || totalUnregistered > 0;

  if (hasChanges) {
    const adminIds = await getUserIdsWithPermission("system.alerts");

    try {
      await notifyWhatsAppScanResults({
        deactivatedUsers: toDeactivate.map((u) => ({
          name: u.name,
          phone: u.phone,
        })),
        reactivatedUsers: toReactivate.map((u) => ({
          name: u.name,
          phone: u.phone,
        })),
        scannedGroups: groups.map((g) => g.name),
        unregisteredByGroup,
        userIds: adminIds,
      });
    } catch (error) {
      log.error(error instanceof Error ? error : String(error));
    }
  }

  log.set({ event: "job_complete" });
  log.emit();
}
