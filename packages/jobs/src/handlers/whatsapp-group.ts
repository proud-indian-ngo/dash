import { db } from "@pi-dash/db";
import { user } from "@pi-dash/db/schema/auth";
import { team, teamMember } from "@pi-dash/db/schema/team";
import { teamEvent, teamEventMember } from "@pi-dash/db/schema/team-event";
import { whatsappGroup } from "@pi-dash/db/schema/whatsapp-group";
import { isCloudApiEnabled } from "@pi-dash/whatsapp/cloud";
import {
  addOrInviteToWhatsAppGroup,
  addUsersToWhatsAppGroup,
  inviteToWhatsAppGroup,
  createWhatsAppGroup,
  getAllGroupJidsForUser,
  getTeamWhatsAppGroupJid,
  manageOrientationGroupMembership,
  removeFromWhatsAppGroup,
} from "@pi-dash/whatsapp/groups";
import {
  filterGroupable,
  getGroupablePhone,
  getUserPhone,
  getUserPhones,
} from "@pi-dash/whatsapp/users";
import { eq } from "drizzle-orm";
import { createRequestLogger } from "evlog";
import type { Job } from "pg-boss";
import { uuidv7 } from "uuidv7";

import {
  enqueue,
  type WhatsAppAddMemberPayload,
  type WhatsAppAddMembersPayload,
  type WhatsAppAddMemberTeamPayload,
  type WhatsAppCreateGroupPayload,
  type WhatsAppManageOrientationPayload,
  type WhatsAppRemoveFromAllGroupsPayload,
  type WhatsAppRemoveMemberPayload,
  type WhatsAppRemoveMemberTeamPayload,
  type WhatsAppSyncUserPayload,
} from "../enqueue";

/** The people on a team or event, who belong in its WhatsApp group. */
async function listEntityMemberIds(
  entityType: WhatsAppCreateGroupPayload["entityType"],
  entityId: string
): Promise<string[]> {
  const rows =
    entityType === "team"
      ? await db
          .select({ userId: teamMember.userId })
          .from(teamMember)
          .where(eq(teamMember.teamId, entityId))
      : await db
          .select({ userId: teamEventMember.userId })
          .from(teamEventMember)
          .where(eq(teamEventMember.eventId, entityId));
  return [...new Set(rows.map((row) => row.userId))];
}

export async function handleWhatsAppCreateGroup(
  jobs: Job<WhatsAppCreateGroupPayload>[]
): Promise<void> {
  await Promise.all(
    jobs.map(async (job) => {
      const log = createRequestLogger({
        method: "JOB",
        path: "whatsapp-create-group",
      });
      const { entityType, entityId, groupName, creatorUserId } = job.data;
      log.set({
        creatorUserId,
        entityId,
        entityType,
        groupName,
        jobId: job.id,
      });

      const creatorPhone = await getGroupablePhone(creatorUserId);
      const participants = creatorPhone ? [creatorPhone] : [];
      const { jid } = await createWhatsAppGroup(groupName, participants);
      const groupId = uuidv7();
      const timestamp = new Date();

      await db.insert(whatsappGroup).values({
        createdAt: timestamp,
        id: groupId,
        jid,
        name: groupName,
        updatedAt: timestamp,
      });

      // Link the group to the entity
      if (entityType === "team") {
        await db
          .update(team)
          .set({ whatsappGroupId: groupId })
          .where(eq(team.id, entityId));
      } else {
        await db
          .update(teamEvent)
          .set({ whatsappGroupId: groupId })
          .where(eq(teamEvent.id, entityId));
      }

      // The group starts with only the creator. Members who joined before
      // it was linked get added or invited by the add-members job. A failure
      // here is logged, not thrown: a retry would create a second group.
      let userIds: string[] = [];
      try {
        userIds = (await listEntityMemberIds(entityType, entityId)).filter(
          (id) => id !== creatorUserId
        );
        if (userIds.length > 0) {
          await enqueue(
            "whatsapp-add-members",
            { groupId, userIds },
            {
              singletonKey: `whatsapp-link-${entityType}-${entityId}-${groupId}`,
            }
          );
        }
      } catch (error) {
        log.error(error instanceof Error ? error : new Error(String(error)));
      }

      log.set({
        event: "job_complete",
        groupId,
        jid,
        memberCount: userIds.length,
      });
      log.emit();
    })
  );
}

export async function handleWhatsAppAddMember(
  jobs: Job<WhatsAppAddMemberPayload>[]
): Promise<void> {
  await Promise.all(
    jobs.map(async (job) => {
      const log = createRequestLogger({
        method: "JOB",
        path: "whatsapp-add-member",
      });
      const { groupId, userId } = job.data;
      log.set({ groupId, jobId: job.id, userId });

      const group = await db.query.whatsappGroup.findFirst({
        where: (row, { eq: equals }) => equals(row.id, groupId),
      });
      if (group) {
        const phone = await getGroupablePhone(userId);
        if (phone) {
          await addOrInviteToWhatsAppGroup(group.jid, phone, userId);
        }
      }

      log.set({ event: "job_complete" });
      log.emit();
    })
  );
}

export async function handleWhatsAppAddMembers(
  jobs: Job<WhatsAppAddMembersPayload>[]
): Promise<void> {
  await Promise.all(
    jobs.map(async (job) => {
      const log = createRequestLogger({
        method: "JOB",
        path: "whatsapp-add-members",
      });
      const { groupId, userIds } = job.data;
      log.set({ groupId, jobId: job.id, userCount: userIds.length });

      const group = await db.query.whatsappGroup.findFirst({
        where: (row, { eq: equals }) => equals(row.id, groupId),
      });
      if (group) {
        const groupable = await filterGroupable(userIds);
        if (isCloudApiEnabled()) {
          const invites = await inviteToWhatsAppGroup(group.jid, groupable);
          log.set({ ...invites });
        } else {
          const phoneMap = await getUserPhones(groupable);
          await addUsersToWhatsAppGroup(group.jid, [...phoneMap.values()]);
        }
      }

      log.set({ event: "job_complete" });
      log.emit();
    })
  );
}

export async function handleWhatsAppRemoveMember(
  jobs: Job<WhatsAppRemoveMemberPayload>[]
): Promise<void> {
  await Promise.all(
    jobs.map(async (job) => {
      const log = createRequestLogger({
        method: "JOB",
        path: "whatsapp-remove-member",
      });
      const { groupId, userId } = job.data;
      log.set({ groupId, jobId: job.id, userId });

      const group = await db.query.whatsappGroup.findFirst({
        where: (row, { eq: equals }) => equals(row.id, groupId),
      });
      if (group) {
        const phone = await getUserPhone(userId);
        if (phone) {
          await removeFromWhatsAppGroup(group.jid, phone);
        }
      }

      log.set({ event: "job_complete" });
      log.emit();
    })
  );
}

export async function handleWhatsAppAddMemberTeam(
  jobs: Job<WhatsAppAddMemberTeamPayload>[]
): Promise<void> {
  await Promise.all(
    jobs.map(async (job) => {
      const log = createRequestLogger({
        method: "JOB",
        path: "whatsapp-add-member-team",
      });
      const { teamId, userId } = job.data;
      log.set({ jobId: job.id, teamId, userId });

      const jid = await getTeamWhatsAppGroupJid(teamId);
      if (jid) {
        const phone = await getGroupablePhone(userId);
        if (phone) {
          await addOrInviteToWhatsAppGroup(jid, phone, userId);
        }
      }

      log.set({ event: "job_complete" });
      log.emit();
    })
  );
}

export async function handleWhatsAppRemoveMemberTeam(
  jobs: Job<WhatsAppRemoveMemberTeamPayload>[]
): Promise<void> {
  await Promise.all(
    jobs.map(async (job) => {
      const log = createRequestLogger({
        method: "JOB",
        path: "whatsapp-remove-member-team",
      });
      const { teamId, userId } = job.data;
      log.set({ jobId: job.id, teamId, userId });

      const jid = await getTeamWhatsAppGroupJid(teamId);
      if (jid) {
        const phone = await getUserPhone(userId);
        if (phone) {
          await removeFromWhatsAppGroup(jid, phone);
        }
      }

      log.set({ event: "job_complete" });
      log.emit();
    })
  );
}

export async function handleWhatsAppRemoveFromAllGroups(
  jobs: Job<WhatsAppRemoveFromAllGroupsPayload>[]
): Promise<void> {
  await Promise.all(
    jobs.map(async (job) => {
      const log = createRequestLogger({
        method: "JOB",
        path: "whatsapp-remove-from-all-groups",
      });
      const { phone, groupJids } = job.data;
      log.set({ groupCount: groupJids.length, jobId: job.id, phone });

      const results = await Promise.allSettled(
        groupJids.map((jid) => removeFromWhatsAppGroup(jid, phone))
      );
      const errors = results.flatMap((result) => {
        if (result.status === "fulfilled") {
          return [];
        }
        const err =
          result.reason instanceof Error
            ? result.reason
            : new Error(String(result.reason));
        log.error(err);
        return [err];
      });

      if (errors.length > 0) {
        log.set({
          event: "job_partial_failure",
          failedCount: errors.length,
          totalCount: groupJids.length,
        });
        log.emit();
        throw new Error(
          `Failed to remove from ${errors.length}/${groupJids.length} groups`
        );
      }

      log.set({ event: "job_complete" });
      log.emit();
    })
  );
}

export async function handleWhatsAppManageOrientation(
  jobs: Job<WhatsAppManageOrientationPayload>[]
): Promise<void> {
  await Promise.all(
    jobs.map(async (job) => {
      const log = createRequestLogger({
        method: "JOB",
        path: "whatsapp-manage-orientation",
      });
      const { userId, isOriented, joinBy, joinOnly } = job.data;
      log.set({ isOriented, jobId: job.id, joinBy, joinOnly, userId });

      await manageOrientationGroupMembership(userId, isOriented, {
        joinBy: joinBy ? new Date(joinBy) : undefined,
        joinOnly,
      });

      log.set({ event: "job_complete" });
      log.emit();
    })
  );
}

/**
 * Puts a person in or out of the groups they belong in (their default group
 * and their teams' and events' groups): out of all of them while banned or
 * without a yes to WhatsApp groups, back into the current ones otherwise.
 */
export async function handleWhatsAppSyncUser(
  jobs: Job<WhatsAppSyncUserPayload>[]
): Promise<void> {
  await Promise.all(
    jobs.map(async (job) => {
      const log = createRequestLogger({
        method: "JOB",
        path: "whatsapp-sync-user",
      });
      const { userId } = job.data;
      log.set({ jobId: job.id, userId });

      const [record] = await db
        .select({ banned: user.banned, phone: user.phone })
        .from(user)
        .where(eq(user.id, userId))
        .limit(1);
      if (!record?.phone) {
        log.set({ event: "job_skipped" });
        log.emit();
        return;
      }
      const { phone } = record;
      const join = !record.banned && (await getGroupablePhone(userId)) !== null;
      // Putting someone back skips past and cancelled events' groups.
      const groupJids = await getAllGroupJidsForUser(userId, {
        currentOnly: join,
      });
      // Each group on its own; a failure is rethrown at the end for a retry.
      const results = await Promise.allSettled(
        groupJids.map((jid) =>
          join
            ? addOrInviteToWhatsAppGroup(jid, phone, userId)
            : removeFromWhatsAppGroup(jid, phone)
        )
      );
      const failed = results.filter((r) => r.status === "rejected");
      for (const result of failed) {
        log.error(
          result.reason instanceof Error
            ? result.reason
            : new Error(String(result.reason))
        );
      }
      log.set({
        event: failed.length > 0 ? "job_partial_failure" : "job_complete",
        groupCount: groupJids.length,
        join,
      });
      log.emit();
      if (failed.length > 0) {
        throw new Error(
          `Failed to sync ${failed.length}/${groupJids.length} groups`
        );
      }
    })
  );
}
