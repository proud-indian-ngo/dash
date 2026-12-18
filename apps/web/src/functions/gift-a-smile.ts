import { env } from "@pi-dash/env/server";
import {
  GIFT_FINANCE_PERMISSION,
  GIFT_REFUND_PERMISSION,
  type WishImportReview,
} from "@pi-dash/shared/gift-a-smile";
import { createServerFn } from "@tanstack/react-start";
import z from "zod";

import { assertServerPermission } from "@/lib/api-auth";
import { runSessionAuditedAction } from "@/lib/audit";
import { mapUnreadableValue } from "@/lib/encrypted-reveal";
import {
  assignInputSchema,
  assignWishes,
  type GiftAttentionRow,
  keepAsDonation,
  listAttention,
  reconcileGiftPayments,
  refundAttention,
  refundWish,
} from "@/lib/gift-a-smile/attention";
import {
  approveBlockGreeting,
  cancelBlock,
  blockFundraiserSchema,
  blockInputSchema,
  blockTransferSchema,
  createBlock,
  createInKindBlock,
  type GiftBlockRow,
  inKindBlockInputSchema,
  linkBlockFundraiser,
  listBlocks,
  recordBlockTransfer,
  revealBlockPan,
  setBlockGreeting,
} from "@/lib/gift-a-smile/blocks";
import {
  buyingList,
  closeCampaign,
  decideMessage,
  type GiftBuyingGroup,
  type GiftHandoverRow,
  type GiftMessageRow,
  handoverList,
  listPendingMessages,
  markGroupBought,
  markNeighbourhoodHandedOver,
  messageDecisionSchema,
  publishResults,
  resultsInputSchema,
  sendDeliveryNotes,
  setSubstituteNote,
  untickBought,
} from "@/lib/gift-a-smile/fulfilment";
import {
  approveFundraiser,
  closeFundraiser,
  decideFundraiserEdit,
  type GiftFundraiserRow,
  listFundraisers,
} from "@/lib/gift-a-smile/fundraisers";
import {
  addPhoto,
  addPhotoSchema,
  approvePhoto,
  blockLogoSchema,
  deletePhoto,
  setBlockLogo,
} from "@/lib/gift-a-smile/images";
import {
  campaignInputSchema,
  type GiftCampaignView,
  type GiftWishRow,
  itemInputSchema,
  wishImportInputSchema,
  wishInputSchema,
} from "@/lib/gift-a-smile/schema";
import {
  confirmWishImport,
  deleteItem,
  getCurrentCampaign,
  listWishes,
  previewWishImport,
  saveCampaign,
  saveItem,
  saveWish,
  setWishlistOpen,
  withdrawWish,
} from "@/lib/gift-a-smile/server";
import { HttpError } from "@/lib/http-error";
import { giftImageUploadSchema } from "@/lib/media-upload";
import { getS3 } from "@/lib/s3";
import { buildTemporaryUploadKey } from "@/lib/temporary-upload";
import { authMiddleware } from "@/middleware/auth";

/**
 * Gift a Smile for coordinators. The tables are server-only (children's
 * names), so the screens talk to these functions rather than Zero. Writes are
 * audited with ids and counts only: never a child's name or a sheet's cells.
 */

const PERMISSION = "gift_a_smile.manage";
const REFUND_PERMISSION = GIFT_REFUND_PERMISSION;
const FINANCE_PERMISSION = GIFT_FINANCE_PERMISSION;

/** The current Campaign with its Items and Wish counts. A read, not audited. */
export const getGiftCampaign = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<GiftCampaignView | null> => {
    await assertServerPermission(context.session, PERMISSION);
    return await getCurrentCampaign();
  });

export const saveGiftCampaign = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(campaignInputSchema)
  .handler(async ({ context, data }) => {
    await assertServerPermission(context.session, PERMISSION);
    if (!context.session) {
      throw new HttpError(401, "Unauthorized");
    }
    const { session } = context;
    return await runSessionAuditedAction(
      session,
      context.headers,
      {
        action:
          data.mode === "create"
            ? "gift_a_smile.campaign.create"
            : "gift_a_smile.campaign.update",
        target: { id: data.id, type: "gift_campaign" },
      },
      async () => await saveCampaign(data, session.user.id)
    );
  });

export const setGiftWishlistOpen = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ campaignId: z.uuid(), open: z.boolean() }))
  .handler(async ({ context, data }) => {
    await assertServerPermission(context.session, PERMISSION);
    if (!context.session) {
      throw new HttpError(401, "Unauthorized");
    }
    await runSessionAuditedAction(
      context.session,
      context.headers,
      {
        action: data.open
          ? "gift_a_smile.campaign.open"
          : "gift_a_smile.campaign.return_to_draft",
        target: { id: data.campaignId, type: "gift_campaign" },
      },
      async () => await setWishlistOpen(data)
    );
  });

export const saveGiftItem = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(itemInputSchema)
  .handler(async ({ context, data }) => {
    await assertServerPermission(context.session, PERMISSION);
    if (!context.session) {
      throw new HttpError(401, "Unauthorized");
    }
    await runSessionAuditedAction(
      context.session,
      context.headers,
      {
        action: "gift_a_smile.item.save",
        target: { id: data.id, type: "gift_item" },
      },
      async () => await saveItem(data)
    );
  });

export const deleteGiftItem = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ campaignId: z.uuid(), itemId: z.uuid() }))
  .handler(async ({ context, data }) => {
    await assertServerPermission(context.session, PERMISSION);
    if (!context.session) {
      throw new HttpError(401, "Unauthorized");
    }
    await runSessionAuditedAction(
      context.session,
      context.headers,
      {
        action: "gift_a_smile.item.delete",
        target: { id: data.itemId, type: "gift_item" },
      },
      async () => await deleteItem(data)
    );
  });

/**
 * The Wishes table's rows, children's names included: the coordinator's
 * working list, so the permission is the gate and the read is not audited.
 */
export const listGiftWishes = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ campaignId: z.uuid() }))
  .handler(async ({ context, data }): Promise<GiftWishRow[]> => {
    await assertServerPermission(context.session, PERMISSION);
    return await listWishes(data.campaignId);
  });

export const saveGiftWish = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(wishInputSchema)
  .handler(async ({ context, data }) => {
    await assertServerPermission(context.session, PERMISSION);
    if (!context.session) {
      throw new HttpError(401, "Unauthorized");
    }
    await runSessionAuditedAction(
      context.session,
      context.headers,
      {
        action:
          data.mode === "create"
            ? "gift_a_smile.wish.create"
            : "gift_a_smile.wish.update",
        target: { id: data.id, type: "gift_wish" },
      },
      async () => await saveWish(data)
    );
  });

export const withdrawGiftWish = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ wishId: z.uuid() }))
  .handler(async ({ context, data }) => {
    await assertServerPermission(context.session, PERMISSION);
    if (!context.session) {
      throw new HttpError(401, "Unauthorized");
    }
    await runSessionAuditedAction(
      context.session,
      context.headers,
      {
        action: "gift_a_smile.wish.withdraw",
        target: { id: data.wishId, type: "gift_wish" },
      },
      async () => await withdrawWish(data.wishId)
    );
  });

/** Checks the sheet and saves nothing, so it is not audited. */
export const previewGiftWishImport = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(wishImportInputSchema)
  .handler(async ({ context, data }): Promise<WishImportReview> => {
    await assertServerPermission(context.session, PERMISSION);
    return await previewWishImport(data);
  });

export const confirmGiftWishImport = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(
    wishImportInputSchema.extend({
      expectedImportable: z.number().int().min(1),
    })
  )
  .handler(async ({ context, data }) => {
    await assertServerPermission(context.session, PERMISSION);
    if (!context.session) {
      throw new HttpError(401, "Unauthorized");
    }
    return await runSessionAuditedAction(
      context.session,
      context.headers,
      {
        action: "gift_a_smile.wish.import",
        metadata: { rowCount: data.expectedImportable },
        target: { id: data.campaignId, type: "gift_campaign" },
      },
      async () => await confirmWishImport(data)
    );
  });

const campaignRef = z.object({ campaignId: z.uuid() });

/** Messages waiting for a coordinator. A read, not audited. */
export const listGiftMessages = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(campaignRef)
  .handler(async ({ context, data }): Promise<GiftMessageRow[]> => {
    await assertServerPermission(context.session, PERMISSION);
    return await listPendingMessages(data.campaignId);
  });

export const decideGiftMessage = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(messageDecisionSchema)
  .handler(async ({ context, data }) => {
    await assertServerPermission(context.session, PERMISSION);
    if (!context.session) {
      throw new HttpError(401, "Unauthorized");
    }
    await runSessionAuditedAction(
      context.session,
      context.headers,
      {
        action: `gift_a_smile.message.${data.action}`,
        // The words stay out of the ledger.
        metadata: { basketId: data.basketId },
        target: { id: data.wishId, type: "gift_wish" },
      },
      async () => await decideMessage(data)
    );
  });

export const closeGiftCampaign = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(campaignRef)
  .handler(async ({ context, data }) => {
    await assertServerPermission(context.session, PERMISSION);
    if (!context.session) {
      throw new HttpError(401, "Unauthorized");
    }
    return await runSessionAuditedAction(
      context.session,
      context.headers,
      {
        action: "gift_a_smile.campaign.close",
        target: { id: data.campaignId, type: "gift_campaign" },
      },
      async () => await closeCampaign(data.campaignId)
    );
  });

/** Gifts to buy and bought, by Item and Neighbourhood. A read, not audited. */
export const getGiftBuyingList = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(campaignRef)
  .handler(async ({ context, data }): Promise<GiftBuyingGroup[]> => {
    await assertServerPermission(context.session, PERMISSION);
    return await buyingList(data.campaignId);
  });

export const markGiftGroupBought = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(
    campaignRef.extend({
      inKindBlockId: z.uuid().nullish(),
      item: z.string().min(1).max(80),
      neighbourhood: z.string().min(1).max(120),
    })
  )
  .handler(async ({ context, data }) => {
    await assertServerPermission(context.session, PERMISSION);
    if (!context.session) {
      throw new HttpError(401, "Unauthorized");
    }
    return await runSessionAuditedAction(
      context.session,
      context.headers,
      {
        action: "gift_a_smile.buying.mark_bought",
        metadata: {
          ...(data.inKindBlockId ? { inKindBlockId: data.inKindBlockId } : {}),
          item: data.item,
          neighbourhood: data.neighbourhood,
        },
        target: { id: data.campaignId, type: "gift_campaign" },
      },
      async () => await markGroupBought(data)
    );
  });

export const untickGiftWishBought = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ wishId: z.uuid() }))
  .handler(async ({ context, data }) => {
    await assertServerPermission(context.session, PERMISSION);
    if (!context.session) {
      throw new HttpError(401, "Unauthorized");
    }
    await runSessionAuditedAction(
      context.session,
      context.headers,
      {
        action: "gift_a_smile.buying.untick",
        target: { id: data.wishId, type: "gift_wish" },
      },
      async () => await untickBought(data.wishId)
    );
  });

export const setGiftSubstituteNote = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(
    z.object({
      note: z.string().trim().max(200).nullable(),
      wishId: z.uuid(),
    })
  )
  .handler(async ({ context, data }) => {
    await assertServerPermission(context.session, PERMISSION);
    if (!context.session) {
      throw new HttpError(401, "Unauthorized");
    }
    await runSessionAuditedAction(
      context.session,
      context.headers,
      {
        action: "gift_a_smile.buying.substitute_note",
        target: { id: data.wishId, type: "gift_wish" },
      },
      async () => await setSubstituteNote(data)
    );
  });

/** Each Neighbourhood's gifts bought and handed over. A read, not audited. */
export const getGiftHandoverList = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(campaignRef)
  .handler(async ({ context, data }): Promise<GiftHandoverRow[]> => {
    await assertServerPermission(context.session, PERMISSION);
    return await handoverList(data.campaignId);
  });

export const markGiftHandedOver = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(campaignRef.extend({ neighbourhood: z.string().min(1).max(120) }))
  .handler(async ({ context, data }) => {
    await assertServerPermission(context.session, PERMISSION);
    if (!context.session) {
      throw new HttpError(401, "Unauthorized");
    }
    return await runSessionAuditedAction(
      context.session,
      context.headers,
      {
        action: "gift_a_smile.handover.mark",
        metadata: { neighbourhood: data.neighbourhood },
        target: { id: data.campaignId, type: "gift_campaign" },
      },
      async () => await markNeighbourhoodHandedOver(data)
    );
  });

export const publishGiftResults = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(resultsInputSchema)
  .handler(async ({ context, data }) => {
    await assertServerPermission(context.session, PERMISSION);
    if (!context.session) {
      throw new HttpError(401, "Unauthorized");
    }
    await runSessionAuditedAction(
      context.session,
      context.headers,
      {
        action: "gift_a_smile.results.publish",
        target: { id: data.campaignId, type: "gift_campaign" },
      },
      async () => await publishResults(data)
    );
  });

export const sendGiftDeliveryNotes = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(campaignRef)
  .handler(async ({ context, data }) => {
    await assertServerPermission(context.session, PERMISSION);
    if (!context.session) {
      throw new HttpError(401, "Unauthorized");
    }
    return await runSessionAuditedAction(
      context.session,
      context.headers,
      {
        action: "gift_a_smile.delivery_note.send",
        target: { id: data.campaignId, type: "gift_campaign" },
      },
      async () => await sendDeliveryNotes(data.campaignId)
    );
  });

/** Payments waiting for a person. A read, not audited. */
export const listGiftAttention = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<GiftAttentionRow[]> => {
    await assertServerPermission(context.session, PERMISSION);
    return await listAttention();
  });

const attentionRef = z.object({ id: z.uuid() });

export const keepGiftAttention = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(attentionRef)
  .handler(async ({ context, data }) => {
    await assertServerPermission(context.session, PERMISSION);
    const session = context.session;
    if (!session) {
      throw new HttpError(401, "Unauthorized");
    }
    await runSessionAuditedAction(
      session,
      context.headers,
      {
        action: "gift_a_smile.attention.keep",
        target: { id: data.id, type: "gift_attention" },
      },
      async () => await keepAsDonation(data.id, session.user.id)
    );
  });

export const assignGiftAttention = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(assignInputSchema)
  .handler(async ({ context, data }) => {
    await assertServerPermission(context.session, PERMISSION);
    const session = context.session;
    if (!session) {
      throw new HttpError(401, "Unauthorized");
    }
    await runSessionAuditedAction(
      session,
      context.headers,
      {
        action: "gift_a_smile.attention.assign",
        metadata: { wishes: data.wishIds.length },
        target: { id: data.id, type: "gift_attention" },
      },
      async () => await assignWishes(data, session.user.id)
    );
  });

/** Admins and finance: sends money back through Razorpay. */
export const refundGiftAttention = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(attentionRef)
  .handler(async ({ context, data }) => {
    await assertServerPermission(context.session, REFUND_PERMISSION);
    const session = context.session;
    if (!session) {
      throw new HttpError(401, "Unauthorized");
    }
    await runSessionAuditedAction(
      session,
      context.headers,
      {
        action: "gift_a_smile.attention.refund",
        target: { id: data.id, type: "gift_attention" },
      },
      async () => await refundAttention(data.id, session.user.id)
    );
  });

/** Admins and finance: refunds one Wish of a paid Basket and frees the Wish. */
export const refundGiftWish = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ wishId: z.uuid() }))
  .handler(async ({ context, data }) => {
    await assertServerPermission(context.session, REFUND_PERMISSION);
    if (!context.session) {
      throw new HttpError(401, "Unauthorized");
    }
    await runSessionAuditedAction(
      context.session,
      context.headers,
      {
        action: "gift_a_smile.wish.refund",
        target: { id: data.wishId, type: "gift_wish" },
      },
      async () => await refundWish(data.wishId)
    );
  });

/** Runs the daily comparison with Razorpay now, for a payment someone is waiting on. */
export const checkGiftPaymentsNow = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    await assertServerPermission(context.session, PERMISSION);
    if (!context.session) {
      throw new HttpError(401, "Unauthorized");
    }
    return await runSessionAuditedAction(
      context.session,
      context.headers,
      { action: "gift_a_smile.payments.check" },
      async () => await reconcileGiftPayments()
    );
  });

/** The Campaign's Fundraisers, with organisers' contact details. A read, not audited. */
export const listGiftFundraisers = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(campaignRef)
  .handler(async ({ context, data }): Promise<GiftFundraiserRow[]> => {
    await assertServerPermission(context.session, PERMISSION);
    return await listFundraisers(data.campaignId);
  });

const fundraiserDecision = z.object({
  action: z.enum(["approve", "approve_edit", "close", "reject_edit"]),
  id: z.uuid(),
  /** The row's `updatedAt` as the list showed it. */
  readAt: z.number().int(),
});

/** Approves a Fundraiser or its edit, discards an edit, or closes the page. */
export const decideGiftFundraiser = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(fundraiserDecision)
  .handler(async ({ context, data }) => {
    await assertServerPermission(context.session, PERMISSION);
    if (!context.session) {
      throw new HttpError(401, "Unauthorized");
    }
    await runSessionAuditedAction(
      context.session,
      context.headers,
      {
        action: `gift_a_smile.fundraiser.${data.action}`,
        target: { id: data.id, type: "gift_fundraiser" },
      },
      async () => {
        if (data.action === "approve") {
          await approveFundraiser(data.id, data.readAt);
        } else if (data.action === "close") {
          await closeFundraiser(data.id);
        } else {
          await decideFundraiserEdit(
            data.id,
            data.action === "approve_edit",
            data.readAt
          );
        }
      }
    );
  });

/** The Campaign's company Blocks. Finance also gets the PAN's last four characters. A read, not audited. */
export const listGiftBlocks = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(campaignRef)
  .handler(async ({ context, data }): Promise<GiftBlockRow[]> => {
    await assertServerPermission(context.session, PERMISSION);
    const canSeePan = await assertServerPermission(
      context.session,
      FINANCE_PERMISSION
    ).then(
      () => true,
      () => false
    );
    return await listBlocks(data.campaignId, canSeePan);
  });

export const createGiftBlock = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(blockInputSchema)
  .handler(async ({ context, data }) => {
    await assertServerPermission(context.session, PERMISSION);
    if (!context.session) {
      throw new HttpError(401, "Unauthorized");
    }
    return await runSessionAuditedAction(
      context.session,
      context.headers,
      {
        action: "gift_a_smile.block.create",
        metadata: { wishes: data.wishCount },
        target: { id: data.campaignId, type: "gift_campaign" },
      },
      async () => await createBlock(data)
    );
  });

/** A company that buys the gifts itself; the import gives it its Wishes. */
export const createGiftInKindBlock = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(inKindBlockInputSchema)
  .handler(async ({ context, data }) => {
    await assertServerPermission(context.session, PERMISSION);
    if (!context.session) {
      throw new HttpError(401, "Unauthorized");
    }
    return await runSessionAuditedAction(
      context.session,
      context.headers,
      {
        action: "gift_a_smile.block.create",
        metadata: { kind: "in_kind" },
        target: { id: data.campaignId, type: "gift_campaign" },
      },
      async () => await createInKindBlock(data)
    );
  });

const blockGreeting = z.object({
  approve: z.boolean().optional(),
  id: z.uuid(),
  text: z.string().trim().max(200).optional(),
});

/** Saves the company greeting, or approves the one saved. */
export const setGiftBlockGreeting = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(blockGreeting)
  .handler(async ({ context, data }) => {
    await assertServerPermission(context.session, PERMISSION);
    if (!context.session) {
      throw new HttpError(401, "Unauthorized");
    }
    await runSessionAuditedAction(
      context.session,
      context.headers,
      {
        action: data.approve
          ? "gift_a_smile.block.greeting_approve"
          : "gift_a_smile.block.greeting",
        target: { id: data.id, type: "gift_block" },
      },
      async () =>
        data.approve
          ? await approveBlockGreeting(data.id)
          : await setBlockGreeting(data.id, data.text ?? null)
    );
  });

export const linkGiftBlockFundraiser = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(blockFundraiserSchema)
  .handler(async ({ context, data }) => {
    await assertServerPermission(context.session, PERMISSION);
    if (!context.session) {
      throw new HttpError(401, "Unauthorized");
    }
    await runSessionAuditedAction(
      context.session,
      context.headers,
      {
        action: "gift_a_smile.block.fundraiser",
        target: { id: data.id, type: "gift_block" },
      },
      async () => await linkBlockFundraiser(data)
    );
  });

/** The company withdrew before paying: its Wishes are freed. */
export const cancelGiftBlock = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ id: z.uuid() }))
  .handler(async ({ context, data }) => {
    await assertServerPermission(context.session, PERMISSION);
    if (!context.session) {
      throw new HttpError(401, "Unauthorized");
    }
    return await runSessionAuditedAction(
      context.session,
      context.headers,
      {
        action: "gift_a_smile.block.cancel",
        target: { id: data.id, type: "gift_block" },
      },
      async () => await cancelBlock(data.id)
    );
  });

/** Finance only: the company's full PAN. Revealing it is recorded in the audit ledger on purpose. */
export const revealGiftBlockPan = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ id: z.uuid() }))
  .handler(async ({ context, data }): Promise<{ pan: string | null }> => {
    await assertServerPermission(context.session, FINANCE_PERMISSION);
    if (!context.session) {
      throw new HttpError(401, "Unauthorized");
    }
    return await runSessionAuditedAction(
      context.session,
      context.headers,
      {
        action: "gift_a_smile.block.pan.reveal",
        target: { id: data.id, type: "gift_block" },
      },
      async () => ({
        pan: await mapUnreadableValue(
          {
            action: "gift_a_smile.block.pan.reveal",
            ids: { blockId: data.id },
            path: "revealGiftBlockPan",
            what: "ID number",
          },
          () => revealBlockPan(data.id)
        ),
      })
    );
  });

/** Finance only: the company's bank transfer arrived; its Wishes are Funded. */
export const recordGiftBlockTransfer = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(blockTransferSchema)
  .handler(async ({ context, data }) => {
    await assertServerPermission(context.session, FINANCE_PERMISSION);
    if (!context.session) {
      throw new HttpError(401, "Unauthorized");
    }
    return await runSessionAuditedAction(
      context.session,
      context.headers,
      {
        action: "gift_a_smile.block.transfer",
        // The bank reference and PAN stay out of the ledger.
        target: { id: data.id, type: "gift_block" },
      },
      async () => await recordBlockTransfer(data)
    );
  });

/** A signed address to put a photo or logo; the file is checked when it is added. */
export const getGiftImageUploadUrl = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(giftImageUploadSchema)
  .handler(async ({ context, data }) => {
    await assertServerPermission(context.session, PERMISSION);
    if (!context.session) {
      throw new HttpError(401, "Unauthorized");
    }
    const key = buildTemporaryUploadKey({
      fileName: data.fileName,
      keyPrefix: env.R2_KEY_PREFIX,
      subfolder: "gift-a-smile",
      userId: context.session.user.id,
    });
    const presignedUrl = (await getS3()).presign(key, {
      expiresIn: 300,
      method: "PUT",
      type: data.mimeType,
    });
    return { key, presignedUrl };
  });

export const addGiftPhoto = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(addPhotoSchema)
  .handler(async ({ context, data }) => {
    await assertServerPermission(context.session, PERMISSION);
    const { session } = context;
    if (!session) {
      throw new HttpError(401, "Unauthorized");
    }
    return await runSessionAuditedAction(
      session,
      context.headers,
      {
        action: "gift_a_smile.photo.add",
        target: { id: data.campaignId, type: "gift_campaign" },
      },
      async () => await addPhoto(data, session.user.id)
    );
  });

const photoRef = z.object({ id: z.uuid() });

/** A coordinator confirms a group photo with no child named; it can then go public. */
export const approveGiftPhoto = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(photoRef)
  .handler(async ({ context, data }) => {
    await assertServerPermission(context.session, PERMISSION);
    const { session } = context;
    if (!session) {
      throw new HttpError(401, "Unauthorized");
    }
    await runSessionAuditedAction(
      session,
      context.headers,
      {
        action: "gift_a_smile.photo.approve",
        target: { id: data.id, type: "gift_photo" },
      },
      async () => await approvePhoto(data.id, session.user.id)
    );
  });

export const deleteGiftPhoto = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(photoRef)
  .handler(async ({ context, data }) => {
    await assertServerPermission(context.session, PERMISSION);
    if (!context.session) {
      throw new HttpError(401, "Unauthorized");
    }
    await runSessionAuditedAction(
      context.session,
      context.headers,
      {
        action: "gift_a_smile.photo.delete",
        target: { id: data.id, type: "gift_photo" },
      },
      async () => await deletePhoto(data.id)
    );
  });

export const setGiftBlockLogo = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(blockLogoSchema)
  .handler(async ({ context, data }) => {
    await assertServerPermission(context.session, PERMISSION);
    const { session } = context;
    if (!session) {
      throw new HttpError(401, "Unauthorized");
    }
    await runSessionAuditedAction(
      session,
      context.headers,
      {
        action: "gift_a_smile.block.logo",
        target: { id: data.id, type: "gift_block" },
      },
      async () => await setBlockLogo(data, session.user.id)
    );
  });
