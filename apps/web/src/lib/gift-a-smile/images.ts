import { db } from "@pi-dash/db";
import {
  giftBlock,
  giftCampaign,
  giftPhoto,
  giftWish,
  giftWishChild,
} from "@pi-dash/db/schema/private/gift-a-smile";
import { env } from "@pi-dash/env/server";
import { enqueue } from "@pi-dash/jobs/enqueue";
import { giftPhotoUrlAt } from "@pi-dash/shared/gift-a-smile";
import { and, asc, count, eq, isNull } from "drizzle-orm";
import { createRequestLogger } from "evlog";
import { uuidv7 } from "uuidv7";
import z from "zod";

import { assertServerPermission, requireSession } from "@/lib/api-auth";
import { trustedClientIp } from "@/lib/client-ip";
import { HttpError } from "@/lib/http-error";
import { publishImageUpload } from "@/lib/image-upload";
import { checkRateLimit, rateLimitResponse } from "@/lib/rate-limit";
import { getS3 } from "@/lib/s3";

/**
 * Server-only. Handover photos and company logos: coordinators upload them,
 * and the dashboard serves them to the website from its own origin, which the
 * website's CSP allows. Rules: docs/architecture/gift-a-smile.md#photos-and-logos.
 */

/** The most photos one season's results show. */
const MAX_PHOTOS = 12;

/** A logo's public address; the key's last part changes with each upload. */
export function giftLogoUrl(blockId: string, logoKey: string): string {
  const url = new URL(
    `/api/gift-a-smile/logos/${blockId}`,
    env.BETTER_AUTH_URL
  );
  url.searchParams.set("v", logoKey.slice(logoKey.lastIndexOf("/") + 1));
  return url.toString();
}

export interface GiftPhotoRow {
  alt: string;
  approved: boolean;
  id: string;
  url: string;
}

export async function listPhotos(campaignId: string): Promise<GiftPhotoRow[]> {
  const rows = await db
    .select()
    .from(giftPhoto)
    .where(eq(giftPhoto.campaignId, campaignId))
    .orderBy(asc(giftPhoto.createdAt));
  return rows.map((row) => ({
    alt: row.alt,
    approved: row.approvedAt !== null,
    id: row.id,
    url: giftPhotoUrlAt(env.BETTER_AUTH_URL, row.id),
  }));
}

/** Whether the description holds the first name of a child on the season's list. */
async function namesAChild(campaignId: string, alt: string): Promise<boolean> {
  const words = new Set(alt.toLowerCase().match(/\p{L}+/gu) ?? []);
  const children = await db
    .select({ firstName: giftWishChild.firstName })
    .from(giftWishChild)
    .innerJoin(giftWish, eq(giftWish.id, giftWishChild.wishId))
    .where(eq(giftWish.campaignId, campaignId));
  return children.some((child) =>
    (child.firstName.toLowerCase().match(/\p{L}+/gu) ?? []).some((name) =>
      words.has(name)
    )
  );
}

const uploadKey = z.string().min(1).max(1024);

export const addPhotoSchema = z.object({
  alt: z.string().trim().min(1).max(200),
  campaignId: z.uuid(),
  key: uploadKey,
});

/** Stores an uploaded photo, waiting for a coordinator's check. */
export async function addPhoto(
  input: z.infer<typeof addPhotoSchema>,
  userId: string
): Promise<{ id: string }> {
  const [campaign] = await db
    .select({ id: giftCampaign.id })
    .from(giftCampaign)
    .where(eq(giftCampaign.id, input.campaignId));
  if (!campaign) {
    throw new HttpError(404, "Campaign not found");
  }
  const [{ total } = { total: 0 }] = await db
    .select({ total: count() })
    .from(giftPhoto)
    .where(eq(giftPhoto.campaignId, input.campaignId));
  if (total >= MAX_PHOTOS) {
    throw new HttpError(409, `A season shows ${MAX_PHOTOS} photos at most`);
  }
  if (await namesAChild(input.campaignId, input.alt)) {
    throw new HttpError(
      400,
      "The description names a child on the list. Describe the group instead."
    );
  }
  const { key } = await publishImageUpload({
    key: input.key,
    keyPrefix: env.R2_KEY_PREFIX,
    scopeId: input.campaignId,
    surface: "gift-a-smile",
    userId,
  });
  const id = uuidv7();
  await db.insert(giftPhoto).values({
    alt: input.alt,
    campaignId: input.campaignId,
    createdAt: new Date(),
    id,
    objectKey: key,
    uploadedBy: userId,
  });
  return { id };
}

/** A coordinator has checked it: a group photo, no child named. */
export async function approvePhoto(id: string, userId: string): Promise<void> {
  const rows = await db
    .update(giftPhoto)
    .set({ approvedAt: new Date(), approvedBy: userId })
    .where(and(eq(giftPhoto.id, id), isNull(giftPhoto.approvedAt)))
    .returning({ id: giftPhoto.id });
  if (rows.length === 0) {
    throw new HttpError(409, "The photo is gone or already approved");
  }
}

export async function deletePhoto(id: string): Promise<void> {
  const [row] = await db
    .delete(giftPhoto)
    .where(eq(giftPhoto.id, id))
    .returning({ objectKey: giftPhoto.objectKey });
  if (!row) {
    throw new HttpError(404, "Photo not found");
  }
  await enqueue("delete-r2-object", {
    mode: "if-unreferenced",
    r2Key: row.objectKey,
  });
}

export const blockLogoSchema = z.object({
  id: z.uuid(),
  key: uploadKey,
});

/** Stores an uploaded logo in place of the Block's old one. */
export async function setBlockLogo(
  input: z.infer<typeof blockLogoSchema>,
  userId: string
): Promise<void> {
  const [block] = await db
    .select({ logoKey: giftBlock.logoKey })
    .from(giftBlock)
    .where(eq(giftBlock.id, input.id));
  if (!block) {
    throw new HttpError(404, "Block not found");
  }
  const { key: logoKey } = await publishImageUpload({
    key: input.key,
    keyPrefix: env.R2_KEY_PREFIX,
    scopeId: input.id,
    surface: "gift-a-smile",
    userId,
  });
  await db
    .update(giftBlock)
    .set({ logoKey, updatedAt: new Date() })
    .where(eq(giftBlock.id, input.id));
  if (block.logoKey) {
    await enqueue("delete-r2-object", {
      mode: "if-unreferenced",
      r2Key: block.logoKey,
    });
  }
}

/**
 * The stored image behind a public address, and whether anyone may see it:
 * a photo once approved and the results are out, a logo while its Block
 * stands. Otherwise only coordinators may, to check it.
 */
export async function giftImage(
  kind: "logo" | "photo",
  id: string
): Promise<{ key: string; public: boolean } | null> {
  if (!z.uuid().safeParse(id).success) {
    return null;
  }
  if (kind === "logo") {
    const [block] = await db
      .select({ cancelledAt: giftBlock.cancelledAt, key: giftBlock.logoKey })
      .from(giftBlock)
      .where(eq(giftBlock.id, id));
    return block?.key
      ? { key: block.key, public: block.cancelledAt === null }
      : null;
  }
  const [photo] = await db
    .select({
      approvedAt: giftPhoto.approvedAt,
      key: giftPhoto.objectKey,
      resultsPublishedAt: giftCampaign.resultsPublishedAt,
    })
    .from(giftPhoto)
    .innerJoin(giftCampaign, eq(giftCampaign.id, giftPhoto.campaignId))
    .where(eq(giftPhoto.id, id));
  return photo
    ? {
        key: photo.key,
        public: photo.approvedAt !== null && photo.resultsPublishedAt !== null,
      }
    : null;
}

/** The image's bytes from R2, passed through the dashboard's origin. */
async function giftImageResponse(
  key: string,
  isPublic: boolean
): Promise<Response> {
  const s3 = await getS3();
  const [bytes, stat] = await Promise.all([
    s3.file(key).arrayBuffer(),
    s3.stat(key),
  ]);
  return new Response(bytes, {
    headers: {
      // Short, so a photo taken down leaves the website soon.
      "Cache-Control": isPublic
        ? "public, max-age=300"
        : "private, max-age=0, no-store",
      "Content-Security-Policy": "default-src 'none'",
      "Content-Type": stat.type,
      "Cross-Origin-Resource-Policy": "cross-origin",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

/** `GET /api/gift-a-smile/photos/:id` and `logos/:id`. */
export async function handleGiftImage(
  request: Request,
  kind: "logo" | "photo",
  id: string
): Promise<Response> {
  const rateLimit = checkRateLimit(
    `gift-a-smile:image:${trustedClientIp(request) ?? "unknown"}`,
    600
  );
  if (!rateLimit.allowed) {
    return rateLimitResponse(rateLimit);
  }
  const notFound = Response.json({ error: "Not found" }, { status: 404 });
  try {
    const image = await giftImage(kind, id);
    if (!image) {
      return notFound;
    }
    if (!image.public) {
      const auth = await requireSession(request);
      if ("error" in auth) {
        return notFound;
      }
      try {
        await assertServerPermission(auth.session, "gift_a_smile.manage");
      } catch {
        return notFound;
      }
    }
    return await giftImageResponse(image.key, image.public);
  } catch (error) {
    const log = createRequestLogger({
      method: "GET",
      path: `/api/gift-a-smile/${kind}s/$id`,
    });
    log.error(error instanceof Error ? error : String(error));
    log.emit();
    return Response.json({ error: "Image unavailable" }, { status: 500 });
  }
}
