import type { WishImportReview } from "@pi-dash/shared/gift-a-smile";
import { createServerFn } from "@tanstack/react-start";
import z from "zod";

import { assertServerPermission } from "@/lib/api-auth";
import { runSessionAuditedAction } from "@/lib/audit";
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
import { authMiddleware } from "@/middleware/auth";

/**
 * Gift a Smile for coordinators. The tables are server-only (children's
 * names), so the screens talk to these functions rather than Zero. Writes are
 * audited with ids and counts only: never a child's name or a sheet's cells.
 */

const PERMISSION = "gift_a_smile.manage";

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
