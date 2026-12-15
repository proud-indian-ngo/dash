import {
  giftPhotoUrlAt,
  type PublicGiftCampaignSource,
  type PublicGiftWishSource,
} from "@pi-dash/shared/gift-a-smile";
import { and, asc, desc, eq, inArray, isNotNull, isNull } from "drizzle-orm";

import { db } from "..";
import {
  giftBasket,
  giftCampaign,
  giftFundraiser,
  giftPhoto,
  giftWish,
} from "../schema/private/gift-a-smile";

export interface PublicGiftSource {
  campaign: PublicGiftCampaignSource | null;
  wishes: PublicGiftWishSource[];
}

/**
 * What the public Gift a Smile API may read: the newest Campaign and its
 * Wishes that are not withdrawn. Allow-list: it never joins `gift_wish_child`.
 * Approved photos show once the results are published, served from `origin`.
 */
export async function getPublicGiftSource(
  origin: string
): Promise<PublicGiftSource> {
  const [campaign] = await db
    .select({
      closesAt: giftCampaign.closesAt,
      handoverDates: giftCampaign.handoverDates,
      id: giftCampaign.id,
      opensAt: giftCampaign.opensAt,
      resultsPublishedAt: giftCampaign.resultsPublishedAt,
      slug: giftCampaign.slug,
      status: giftCampaign.status,
      title: giftCampaign.title,
    })
    .from(giftCampaign)
    .orderBy(desc(giftCampaign.createdAt))
    .limit(1);
  if (!campaign) {
    return { campaign: null, wishes: [] };
  }
  const wishes = await db
    .select({
      age: giftWish.age,
      basketId: giftWish.basketId,
      blockId: giftWish.blockId,
      fundraiser: giftFundraiser.id,
      item: giftWish.item,
      neighbourhood: giftWish.neighbourhood,
      pricePaise: giftWish.pricePaise,
      publicId: giftWish.publicId,
      state: giftWish.state,
    })
    .from(giftWish)
    .leftJoin(giftBasket, eq(giftBasket.id, giftWish.basketId))
    // Only an approved Fundraiser counts; a slug a donor made up does not.
    .leftJoin(
      giftFundraiser,
      and(
        eq(giftFundraiser.slug, giftBasket.fundraiserSlug),
        inArray(giftFundraiser.status, ["live", "closed"])
      )
    )
    .where(
      and(eq(giftWish.campaignId, campaign.id), isNull(giftWish.withdrawnAt))
    )
    // A stable order, so the website's rebuild check sees no false changes.
    .orderBy(asc(giftWish.neighbourhood), asc(giftWish.publicId));
  const photos = campaign.resultsPublishedAt
    ? await db
        .select({ alt: giftPhoto.alt, id: giftPhoto.id })
        .from(giftPhoto)
        .where(
          and(
            eq(giftPhoto.campaignId, campaign.id),
            isNotNull(giftPhoto.approvedAt)
          )
        )
        .orderBy(asc(giftPhoto.createdAt))
    : null;
  return {
    campaign: {
      closesAt: campaign.closesAt.getTime(),
      handoverDates: campaign.handoverDates,
      opensAt: campaign.opensAt.getTime(),
      resultPhotos:
        photos?.map((photo) => ({
          alt: photo.alt,
          url: giftPhotoUrlAt(origin, photo.id),
        })) ?? null,
      slug: campaign.slug,
      status: campaign.status,
      title: campaign.title,
    },
    wishes: wishes.map(({ basketId, blockId, fundraiser, ...wish }) => {
      const paidByDonor = basketId !== null && wish.state !== "held";
      return {
        ...wish,
        paidByDonor,
        // Held means the company has committed but not paid.
        viaCompany: blockId !== null && wish.state !== "held",
        viaFundraiser: paidByDonor && fundraiser !== null,
      };
    }),
  };
}
