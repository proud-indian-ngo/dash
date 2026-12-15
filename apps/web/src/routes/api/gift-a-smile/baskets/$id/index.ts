import { createFileRoute } from "@tanstack/react-router";
import { createRequestLogger } from "evlog";

import { basketState, isBasketId } from "@/lib/gift-a-smile/checkout";
import {
  giftJson,
  giftMethodNotAllowed,
  giftPreflight,
  giftRateLimited,
} from "@/lib/gift-a-smile/public-api";
import { sanitizedError } from "@/lib/safe-errors";

const METHODS = "GET, OPTIONS";
const PER_MINUTE = 30;

/**
 * `GET /api/gift-a-smile/baskets/:id`: where a Basket stands, for a page
 * that reloaded or lost its Checkout sheet. The unguessable id is the only
 * credential, and the answer names Wishes and nothing about the donor.
 */
export const Route = createFileRoute("/api/gift-a-smile/baskets/$id/")({
  server: {
    handlers: {
      ANY: ({ request }) => giftMethodNotAllowed(request, METHODS),
      GET: async ({ params, request }) => {
        const limited = giftRateLimited(request, "basket", PER_MINUTE);
        if (limited) {
          return limited;
        }
        if (!isBasketId(params.id)) {
          return giftJson(request, { error: "not_found" }, 404);
        }
        try {
          const state = await basketState(params.id);
          return state
            ? giftJson(request, state)
            : giftJson(request, { error: "not_found" }, 404);
        } catch (error) {
          const log = createRequestLogger({
            method: "GET",
            path: "/api/gift-a-smile/baskets/:id",
          });
          log.error(sanitizedError(error, "gift_basket_read_failed"));
          log.emit();
          return giftJson(request, { error: "unavailable" }, 500);
        }
      },
      OPTIONS: ({ request }) => giftPreflight(request, METHODS),
    },
  },
});
