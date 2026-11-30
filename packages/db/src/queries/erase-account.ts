import { and, eq, gt, inArray, notInArray } from "drizzle-orm";

import { db } from "..";
import { advancePayment } from "../schema/advance-payment";
import {
  account,
  notificationTopicPreference,
  session,
  user,
} from "../schema/auth";
import { bankAccount } from "../schema/bank-account";
import { eventInterest } from "../schema/event-interest";
import { eventRsvpVote } from "../schema/event-rsvp";
import { trustee } from "../schema/governance";
import { kalakritiEditionMembership } from "../schema/kalakriti";
import { notification } from "../schema/notification";
import { nominee } from "../schema/private/nominee";
import { reimbursement } from "../schema/reimbursement";
import { teamMember } from "../schema/team";
import { teamEvent, teamEventMember } from "../schema/team-event";
import { vendorPayment } from "../schema/vendor";
import { recordConsents } from "./consent";
import { logSelfServiceRequest } from "./data-rights";

export const DELETED_USER_NAME = "Deleted volunteer";

/**
 * Why someone can't delete their own account yet, or null. Each reason is
 * something they can act on or ask us about.
 */
export async function ownErasureBlocker(
  userId: string
): Promise<string | null> {
  const [trusteeRow, claim, advance, payment] = await Promise.all([
    db
      .select({ id: trustee.id })
      .from(trustee)
      .where(eq(trustee.userId, userId))
      .limit(1),
    db
      .select({ id: reimbursement.id })
      .from(reimbursement)
      .where(
        and(
          eq(reimbursement.userId, userId),
          eq(reimbursement.status, "pending")
        )
      )
      .limit(1),
    db
      .select({ id: advancePayment.id })
      .from(advancePayment)
      .where(
        and(
          eq(advancePayment.userId, userId),
          eq(advancePayment.status, "pending")
        )
      )
      .limit(1),
    db
      .select({ id: vendorPayment.id })
      .from(vendorPayment)
      .where(
        and(
          eq(vendorPayment.userId, userId),
          notInArray(vendorPayment.status, ["rejected", "paid", "completed"])
        )
      )
      .limit(1),
  ]);
  if (trusteeRow.length > 0) {
    return "You're on the trustee register, so write to us to close your account.";
  }
  if (claim.length > 0 || advance.length > 0 || payment.length > 0) {
    return "You have a reimbursement or payment still in progress. Wait until it's settled, or withdraw it, before deleting your account.";
  }
  return null;
}

/**
 * Erases a person's account, keeping what the trust must keep: at their
 * request (DPDP s.12(3)), or after INACTIVE_ACCOUNT_YEARS without a sign-in.
 * Their name, email and phone leave the user row, which stays, banned, so
 * their claims, payments and past attendance keep counting without naming
 * them. Sessions, logins, bank accounts, the nominee, notifications, team
 * places, future events, pending interest and RSVP votes go, and Kalakriti
 * memberships stop holding their name, email and phone. A request also
 * withdraws consent and is logged with their name and email, the restricted
 * record Rule 8(3) keeps.
 */
export async function eraseAccount(
  target: { email: string; id: string; name: string },
  reason: "inactive" | "request"
): Promise<void> {
  const userId = target.id;
  const now = new Date();
  await db.transaction(async (tx) => {
    if (reason === "request") {
      await logSelfServiceRequest({ kind: "erasure", user: target }, tx);
      await recordConsents(
        {
          answers: {
            account: false,
            analytics: false,
            photos: false,
            whatsapp_groups: false,
          },
          channel: "settings",
          userId,
        },
        tx
      );
    }
    const futureEvents = tx
      .select({ id: teamEvent.id })
      .from(teamEvent)
      .where(gt(teamEvent.startTime, now));
    await tx
      .delete(teamEventMember)
      .where(
        and(
          eq(teamEventMember.userId, userId),
          inArray(teamEventMember.eventId, futureEvents)
        )
      );
    await tx
      .delete(eventInterest)
      .where(
        and(
          eq(eventInterest.userId, userId),
          eq(eventInterest.status, "pending")
        )
      );
    await tx.delete(eventRsvpVote).where(eq(eventRsvpVote.userId, userId));
    await tx
      .update(kalakritiEditionMembership)
      .set({
        snapshotEmail: null,
        snapshotName: DELETED_USER_NAME,
        snapshotPhone: null,
        updatedAt: now,
      })
      .where(eq(kalakritiEditionMembership.userId, userId));
    await tx.delete(teamMember).where(eq(teamMember.userId, userId));
    await tx.delete(bankAccount).where(eq(bankAccount.userId, userId));
    await tx.delete(nominee).where(eq(nominee.userId, userId));
    await tx.delete(notification).where(eq(notification.userId, userId));
    await tx
      .delete(notificationTopicPreference)
      .where(eq(notificationTopicPreference.userId, userId));
    await tx.delete(session).where(eq(session.userId, userId));
    await tx.delete(account).where(eq(account.userId, userId));
    await tx
      .update(user)
      .set({
        banned: true,
        banExpires: null,
        banReason:
          reason === "request"
            ? "Deleted their account"
            : "Deleted after years without signing in",
        email: `deleted-${userId}@deleted.invalid`,
        emailVerified: false,
        image: null,
        isActive: false,
        isOnWhatsapp: false,
        name: DELETED_USER_NAME,
        phone: null,
        registrationGroup: null,
      })
      .where(eq(user.id, userId));
  });
}
