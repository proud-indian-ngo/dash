import {
  DATA_REQUEST_RETENTION_YEARS,
  GIFT_PERSONAL_DATA_RETENTION_DAYS,
  LOG_RETENTION_MONTHS,
  PSEUDONYMISED_ACTOR,
  RECORD_AUDIT_AREAS,
} from "@pi-dash/shared/retention";
import {
  and,
  inArray,
  isNotNull,
  lt,
  ne,
  notInArray,
  or,
  sql,
} from "drizzle-orm";

import { db } from "..";
import { auditLog } from "../schema/audit-log";
import { session } from "../schema/auth";
import { eventRsvpVote } from "../schema/event-rsvp";
import { dataRightsRequest } from "../schema/private/data-rights";
import {
  giftBasket,
  giftBasketWish,
  giftBlock,
  giftCampaign,
  giftFundraiser,
  giftWish,
  giftWishChild,
} from "../schema/private/gift-a-smile";

const logCutoff = sql`now() - make_interval(months => ${LOG_RETENTION_MONTHS})`;

/**
 * Applies the retention schedule to logs: sessions (IP and browser) and
 * WhatsApp RSVP votes go, old audit entries outside money and governance
 * lose their actor's name, and data requests go 3 years after closing.
 * Email and WhatsApp send logs prune themselves at 90 days. Gift a Smile
 * words, contact details and children's details go 90 days after the handover
 * (`pruneGiftPersonalData`).
 */
export async function applyRetention() {
  const [sessions, rsvpVotes, auditEntries, dataRequests, gift] =
    await Promise.all([
      db
        .delete(session)
        .where(lt(session.createdAt, logCutoff))
        .returning({ id: session.id }),
      db
        .delete(eventRsvpVote)
        .where(lt(eventRsvpVote.votedAt, logCutoff))
        .returning({ id: eventRsvpVote.id }),
      // The one change the audit log takes: it stays complete, without names.
      db
        .update(auditLog)
        .set({ actorName: PSEUDONYMISED_ACTOR, impersonatorName: null })
        .where(
          and(
            lt(auditLog.attemptedAt, logCutoff),
            ne(auditLog.actorName, PSEUDONYMISED_ACTOR),
            notInArray(sql`split_part(${auditLog.action}, '.', 1)`, [
              ...RECORD_AUDIT_AREAS,
            ])
          )
        )
        .returning({ id: auditLog.id }),
      db
        .delete(dataRightsRequest)
        .where(
          and(
            isNotNull(dataRightsRequest.closedAt),
            lt(
              dataRightsRequest.closedAt,
              sql`now() - make_interval(years => ${DATA_REQUEST_RETENTION_YEARS})`
            )
          )
        )
        .returning({ id: dataRightsRequest.id }),
      pruneGiftPersonalData(),
    ]);
  return {
    auditEntries: auditEntries.length,
    dataRequests: dataRequests.length,
    ...gift,
    rsvpVotes: rsvpVotes.length,
    sessions: sessions.length,
  };
}

/**
 * Deletes what Gift a Smile kept only to write to donors, print their Cards
 * and hand the gifts over, once the Campaign's last handover day is 90 days
 * past: donors' email, phone, address and words, the Cards' words, company
 * greetings, organisers' email and phone, and each child's identity row. The
 * Wish stays for the totals; donors' names, amounts and payment ids stay with
 * the payment records.
 */
async function pruneGiftPersonalData() {
  const pastCampaigns = db
    .select({ id: giftCampaign.id })
    .from(giftCampaign)
    .where(
      sql`(SELECT max(day) FROM unnest(${giftCampaign.handoverDates}) AS day) < current_date - ${GIFT_PERSONAL_DATA_RETENTION_DAYS}::int`
    );
  const [baskets, cards, greetings, organisers, children] = await Promise.all([
    db
      .update(giftBasket)
      .set({
        addressLine1: null,
        addressLine2: null,
        city: null,
        donorEmail: null,
        donorPhone: null,
        message: null,
        pan: null,
        pincode: null,
        signOffText: null,
        state: null,
      })
      .where(
        and(
          inArray(giftBasket.campaignId, pastCampaigns),
          or(
            isNotNull(giftBasket.donorEmail),
            isNotNull(giftBasket.donorPhone),
            isNotNull(giftBasket.message),
            isNotNull(giftBasket.signOffText),
            isNotNull(giftBasket.addressLine1),
            isNotNull(giftBasket.pan)
          )
        )
      )
      .returning({ id: giftBasket.id }),
    db
      .update(giftBasketWish)
      .set({ cardText: null, messageText: null })
      .where(
        and(
          inArray(
            giftBasketWish.basketId,
            db
              .select({ id: giftBasket.id })
              .from(giftBasket)
              .where(inArray(giftBasket.campaignId, pastCampaigns))
          ),
          or(
            isNotNull(giftBasketWish.cardText),
            isNotNull(giftBasketWish.messageText)
          )
        )
      )
      .returning({ id: giftBasketWish.wishId }),
    db
      .update(giftBlock)
      .set({ greetingText: null })
      .where(
        and(
          inArray(giftBlock.campaignId, pastCampaigns),
          isNotNull(giftBlock.greetingText)
        )
      )
      .returning({ id: giftBlock.id }),
    db
      .update(giftFundraiser)
      .set({ organiserEmail: null, organiserPhone: null })
      .where(
        and(
          inArray(giftFundraiser.campaignId, pastCampaigns),
          or(
            isNotNull(giftFundraiser.organiserEmail),
            isNotNull(giftFundraiser.organiserPhone)
          )
        )
      )
      .returning({ id: giftFundraiser.id }),
    db
      .delete(giftWishChild)
      .where(
        inArray(
          giftWishChild.wishId,
          db
            .select({ id: giftWish.id })
            .from(giftWish)
            .where(inArray(giftWish.campaignId, pastCampaigns))
        )
      )
      .returning({ id: giftWishChild.wishId }),
  ]);
  return {
    giftBaskets: baskets.length,
    giftCards: cards.length,
    giftChildren: children.length,
    giftGreetings: greetings.length,
    giftOrganisers: organisers.length,
  };
}
