import { createFileRoute } from "@tanstack/react-router";
import { createRequestLogger } from "evlog";

import { publicFundraiser } from "@/lib/gift-a-smile/fundraisers";
import {
  giftJson,
  giftMethodNotAllowed,
  giftPreflight,
  giftRateLimited,
} from "@/lib/gift-a-smile/public-api";
import { sanitizedError } from "@/lib/safe-errors";

const METHODS = "GET, OPTIONS";
const PER_MINUTE = 120;
const SLUG = /^[a-z0-9-]{1,60}$/;

/**
 * `GET /api/gift-a-smile/fundraisers/:slug`: a Fundraiser's public page,
 * read by the visitor's browser and by the website's share-preview function
 * (which sends no Origin). 404 until a coordinator has approved it.
 */
export const Route = createFileRoute("/api/gift-a-smile/fundraisers/$slug")({
  server: {
    handlers: {
      ANY: ({ request }) => giftMethodNotAllowed(request, METHODS),
      GET: async ({ params, request }) => {
        const limited = giftRateLimited(request, "fundraiser", PER_MINUTE);
        if (limited) {
          return limited;
        }
        try {
          const fundraiser = SLUG.test(params.slug)
            ? await publicFundraiser(params.slug)
            : null;
          return fundraiser
            ? giftJson(request, fundraiser)
            : giftJson(request, { error: "not_found" }, 404);
        } catch (error) {
          const log = createRequestLogger({
            method: "GET",
            path: "/api/gift-a-smile/fundraisers/:slug",
          });
          log.error(sanitizedError(error, "gift_fundraiser_read_failed"));
          log.emit();
          return giftJson(request, { error: "unavailable" }, 500);
        }
      },
      OPTIONS: ({ request }) => giftPreflight(request, METHODS),
    },
  },
});
