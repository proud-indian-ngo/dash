import { and, desc, eq, isNull, sql } from "drizzle-orm";

import { db } from "..";
import {
  advancePayment,
  advancePaymentLineItem,
} from "../schema/advance-payment";
import { notificationTopicPreference, session, user } from "../schema/auth";
import { bankAccount } from "../schema/bank-account";
import {
  policy,
  policyAcknowledgement,
  policyVersion,
} from "../schema/declarations";
import { eventInterest } from "../schema/event-interest";
import { eventPhoto } from "../schema/event-photo";
import { eventUpdate } from "../schema/event-update";
import { consentRecord } from "../schema/private/consent";
import { dataRightsRequest } from "../schema/private/data-rights";
import { nominee } from "../schema/private/nominee";
import { reimbursement, reimbursementLineItem } from "../schema/reimbursement";
import { team, teamMember } from "../schema/team";
import { teamEvent, teamEventMember } from "../schema/team-event";
import { vendor, vendorPayment, vendorPaymentLineItem } from "../schema/vendor";

/**
 * Rupees, from a sum of paise. The sums below name the outer table in plain
 * SQL: Drizzle writes a column of the selected table without its table name,
 * which inside the subquery would mean the line item's own id.
 */
const rupees = (paise: unknown) => Number(paise ?? 0) / 100;

/**
 * Everything the dashboard holds about one person that they gave or made,
 * for their access request (DPDP s.11). Leaves out secrets (password hashes,
 * session tokens), what staff wrote about them, and other people's data.
 */
export async function loadPersonalData(userId: string) {
  const [profile] = await db
    .select({
      createdAt: user.createdAt,
      email: user.email,
      isOnWhatsapp: user.isOnWhatsapp,
      name: user.name,
      phone: user.phone,
      role: user.role,
    })
    .from(user)
    .where(eq(user.id, userId));
  if (!profile) {
    return null;
  }

  const [
    consents,
    teams,
    events,
    interests,
    updates,
    photos,
    reimbursements,
    advancePayments,
    vendorPayments,
    bankAccounts,
    policies,
    notificationPreferences,
    sessions,
    dataRequests,
    nominees,
  ] = await Promise.all([
    db
      .select({
        channel: consentRecord.channel,
        granted: consentRecord.granted,
        noticeVersion: consentRecord.noticeVersion,
        purpose: consentRecord.purpose,
        recordedAt: consentRecord.recordedAt,
      })
      .from(consentRecord)
      .where(eq(consentRecord.userId, userId))
      .orderBy(consentRecord.recordedAt),
    db
      .select({
        joinedAt: teamMember.joinedAt,
        role: teamMember.role,
        team: team.name,
      })
      .from(teamMember)
      .innerJoin(team, eq(team.id, teamMember.teamId))
      .where(eq(teamMember.userId, userId))
      .orderBy(teamMember.joinedAt),
    db
      .select({
        addedAt: teamEventMember.addedAt,
        attendance: teamEventMember.attendance,
        event: teamEvent.name,
        startsAt: teamEvent.startTime,
      })
      .from(teamEventMember)
      .innerJoin(teamEvent, eq(teamEvent.id, teamEventMember.eventId))
      .where(eq(teamEventMember.userId, userId))
      .orderBy(teamEvent.startTime),
    db
      .select({
        createdAt: eventInterest.createdAt,
        event: teamEvent.name,
        message: eventInterest.message,
        status: eventInterest.status,
      })
      .from(eventInterest)
      .innerJoin(teamEvent, eq(teamEvent.id, eventInterest.eventId))
      .where(eq(eventInterest.userId, userId))
      .orderBy(eventInterest.createdAt),
    db
      .select({
        content: eventUpdate.content,
        createdAt: eventUpdate.createdAt,
        event: teamEvent.name,
        status: eventUpdate.status,
      })
      .from(eventUpdate)
      .innerJoin(teamEvent, eq(teamEvent.id, eventUpdate.eventId))
      .where(eq(eventUpdate.createdBy, userId))
      .orderBy(eventUpdate.createdAt),
    db
      .select({
        caption: eventPhoto.caption,
        event: teamEvent.name,
        status: eventPhoto.status,
        takenAt: eventPhoto.takenAt,
        uploadedAt: eventPhoto.createdAt,
      })
      .from(eventPhoto)
      .innerJoin(teamEvent, eq(teamEvent.id, eventPhoto.eventId))
      .where(eq(eventPhoto.uploadedBy, userId))
      .orderBy(eventPhoto.createdAt),
    db
      .select({
        amountPaise: sql<string>`(select coalesce(sum(${reimbursementLineItem.amountPaise}), 0) from ${reimbursementLineItem} where ${reimbursementLineItem.reimbursementId} = "reimbursement"."id")`,
        expenseDate: reimbursement.expenseDate,
        paidTo: reimbursement.bankAccountName,
        status: reimbursement.status,
        submittedAt: reimbursement.submittedAt,
        title: reimbursement.title,
      })
      .from(reimbursement)
      .where(eq(reimbursement.userId, userId))
      .orderBy(reimbursement.createdAt),
    db
      .select({
        amountPaise: sql<string>`(select coalesce(sum(${advancePaymentLineItem.amountPaise}), 0) from ${advancePaymentLineItem} where ${advancePaymentLineItem.advancePaymentId} = "advance_payment"."id")`,
        status: advancePayment.status,
        submittedAt: advancePayment.submittedAt,
        title: advancePayment.title,
      })
      .from(advancePayment)
      .where(eq(advancePayment.userId, userId))
      .orderBy(advancePayment.createdAt),
    db
      .select({
        amountPaise: sql<string>`(select coalesce(sum(${vendorPaymentLineItem.amountPaise}), 0) from ${vendorPaymentLineItem} where ${vendorPaymentLineItem.vendorPaymentId} = "vendor_payment"."id")`,
        status: vendorPayment.status,
        submittedAt: vendorPayment.submittedAt,
        title: vendorPayment.title,
        vendor: vendor.name,
      })
      .from(vendorPayment)
      .innerJoin(vendor, eq(vendor.id, vendorPayment.vendorId))
      .where(eq(vendorPayment.userId, userId))
      .orderBy(vendorPayment.createdAt),
    db
      .select({
        accountName: bankAccount.accountName,
        accountNumberLast4: bankAccount.accountNumberLast4,
        ifscCode: bankAccount.ifscCode,
        isDefault: bankAccount.isDefault,
        upiId: bankAccount.upiIdMasked,
      })
      .from(bankAccount)
      .where(eq(bankAccount.userId, userId)),
    db
      .select({
        acknowledgedAt: policyAcknowledgement.acknowledgedAt,
        policy: policy.title,
        version: policyVersion.version,
      })
      .from(policyAcknowledgement)
      .innerJoin(
        policyVersion,
        eq(policyVersion.id, policyAcknowledgement.policyVersionId)
      )
      .innerJoin(policy, eq(policy.id, policyVersion.policyId))
      .where(eq(policyAcknowledgement.userId, userId))
      .orderBy(policyAcknowledgement.acknowledgedAt),
    db
      .select({
        email: notificationTopicPreference.emailEnabled,
        inbox: notificationTopicPreference.inboxEnabled,
        topic: notificationTopicPreference.topicId,
        whatsapp: notificationTopicPreference.whatsappEnabled,
      })
      .from(notificationTopicPreference)
      .where(eq(notificationTopicPreference.userId, userId)),
    db
      .select({
        createdAt: session.createdAt,
        expiresAt: session.expiresAt,
        ipAddress: session.ipAddress,
        userAgent: session.userAgent,
      })
      .from(session)
      // Sessions an admin opened as them hold the admin's IP and browser.
      .where(and(eq(session.userId, userId), isNull(session.impersonatedBy)))
      .orderBy(desc(session.createdAt)),
    db
      .select({
        closedAt: dataRightsRequest.closedAt,
        kind: dataRightsRequest.kind,
        receivedAt: dataRightsRequest.receivedAt,
        status: dataRightsRequest.status,
      })
      .from(dataRightsRequest)
      .where(eq(dataRightsRequest.userId, userId))
      .orderBy(dataRightsRequest.receivedAt),
    db
      .select({
        contact: nominee.contact,
        name: nominee.name,
        relationship: nominee.relationship,
      })
      .from(nominee)
      .where(eq(nominee.userId, userId)),
  ]);

  return {
    advancePayments: advancePayments.map(({ amountPaise, ...row }) => ({
      ...row,
      amountRupees: rupees(amountPaise),
    })),
    // Numbers and UPI IDs are stored encrypted; the export gives the last
    // four and the masked UPI ID, as everywhere else they are shown.
    bankAccounts: bankAccounts.map(({ accountNumberLast4, ...row }) => ({
      ...row,
      accountNumber: accountNumberLast4 ? `ending ${accountNumberLast4}` : null,
    })),
    consents,
    dataRequests,
    eventInterests: interests,
    eventPhotos: photos,
    eventUpdates: updates,
    events,
    nominee: nominees[0] ?? null,
    notificationPreferences,
    policiesAccepted: policies,
    profile,
    reimbursements: reimbursements.map(({ amountPaise, ...row }) => ({
      ...row,
      amountRupees: rupees(amountPaise),
    })),
    sessions,
    teams,
    vendorPayments: vendorPayments.map(({ amountPaise, ...row }) => ({
      ...row,
      amountRupees: rupees(amountPaise),
    })),
  };
}
