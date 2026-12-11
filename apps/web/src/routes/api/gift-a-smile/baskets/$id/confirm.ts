import { createFileRoute } from "@tanstack/react-router";
import { createRequestLogger } from "evlog";

import { confirmBasket, isBasketId } from "@/lib/gift-a-smile/checkout";
import {
  giftJson,
  giftMethodNotAllowed,
  giftPreflight,
  giftWriteBody,
} from "@/lib/gift-a-smile/public-api";
import { sanitizedError } from "@/lib/safe-errors";

const METHODS = "POST, OPTIONS";
const PER_MINUTE = 30;

/**
 * `POST /api/gift-a-smile/baskets/:id/confirm`: Checkout's success handler.
 * Verifies Razorpay's signature and answers with the Basket's result,
 * doing the webhook's work when it has not arrived. Safe to repeat.
 * Authorised by the signature, outside the audit ledger.
 */
export const Route = createFileRoute("/api/gift-a-smile/baskets/$id/confirm")({
  server: {
    handlers: {
      ANY: ({ request }) => giftMethodNotAllowed(request, METHODS),
      OPTIONS: ({ request }) => giftPreflight(request, METHODS),
      POST: async ({ params, request }) => {
        const gate = await giftWriteBody(request, "confirm", PER_MINUTE);
        if ("response" in gate) {
          return gate.response;
        }
        if (!isBasketId(params.id)) {
          return giftJson(request, { error: "not_found" }, 404);
        }
        try {
          const confirmed = await confirmBasket(params.id, gate.body);
          if (confirmed.kind === "not_found") {
            return giftJson(request, { error: "not_found" }, 404);
          }
          if (confirmed.kind === "invalid_signature") {
            return giftJson(request, { error: "invalid_signature" }, 400);
          }
          return giftJson(request, confirmed.result);
        } catch (error) {
          const log = createRequestLogger({
            method: "POST",
            path: "/api/gift-a-smile/baskets/:id/confirm",
          });
          log.error(sanitizedError(error, "gift_confirm_failed"));
          log.emit();
          return giftJson(request, { error: "unavailable" }, 500);
        }
      },
    },
  },
});
