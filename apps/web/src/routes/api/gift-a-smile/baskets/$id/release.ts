import { createFileRoute } from "@tanstack/react-router";

import { isBasketId, releaseBasket } from "@/lib/gift-a-smile/checkout";
import {
  giftCorsHeaders,
  giftJson,
  giftMethodNotAllowed,
  giftPreflight,
  giftWriteBody,
} from "@/lib/gift-a-smile/public-api";

const METHODS = "POST, OPTIONS";
const PER_MINUTE = 30;

/**
 * `POST /api/gift-a-smile/baskets/:id/release`: Checkout was dismissed or
 * failed. Frees the Wishes at once unless a payment is recorded; always
 * 204, so the answer says nothing about a Basket. Authorised by the
 * unguessable id, outside the audit ledger.
 */
export const Route = createFileRoute("/api/gift-a-smile/baskets/$id/release")({
  server: {
    handlers: {
      ANY: ({ request }) => giftMethodNotAllowed(request, METHODS),
      OPTIONS: ({ request }) => giftPreflight(request, METHODS),
      POST: async ({ params, request }) => {
        const gate = await giftWriteBody(request, "release", PER_MINUTE);
        if ("response" in gate) {
          return gate.response;
        }
        if (!isBasketId(params.id)) {
          return giftJson(request, { error: "not_found" }, 404);
        }
        await releaseBasket(params.id);
        return new Response(null, {
          headers: { ...giftCorsHeaders(request), "Cache-Control": "no-store" },
          status: 204,
        });
      },
    },
  },
});
