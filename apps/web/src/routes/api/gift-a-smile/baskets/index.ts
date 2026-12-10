import { GIFT_TURNSTILE_ACTION } from "@pi-dash/shared/turnstile";
import { createFileRoute } from "@tanstack/react-router";
import { createRequestLogger } from "evlog";

import { trustedClientIp } from "@/lib/client-ip";
import {
  basketForClientKey,
  basketInputSchema,
  type CreateBasketResult,
  createBasket,
  fieldErrors,
  GIFT_CHECKOUT_TIMEOUT,
} from "@/lib/gift-a-smile/checkout";
import {
  giftJson,
  giftMethodNotAllowed,
  giftPreflight,
  giftWriteBody,
} from "@/lib/gift-a-smile/public-api";
import { sanitizedError } from "@/lib/safe-errors";
import { verifyTurnstileToken } from "@/lib/turnstile";

const METHODS = "POST, OPTIONS";
const PER_MINUTE = 10;

/**
 * `POST /api/gift-a-smile/baskets`: a donor pressed Pay. Holds the Wishes
 * and creates the Razorpay order, or says which Wishes were lost. No
 * session and outside the audit ledger: the Basket row is the record. Logs
 * carry the outcome and counts, never the donor.
 */
export const Route = createFileRoute("/api/gift-a-smile/baskets/")({
  server: {
    handlers: {
      ANY: ({ request }) => giftMethodNotAllowed(request, METHODS),
      OPTIONS: ({ request }) => giftPreflight(request, METHODS),
      POST: async ({ request }) => {
        const gate = await giftWriteBody(request, "baskets", PER_MINUTE);
        if ("response" in gate) {
          return gate.response;
        }
        const parsed = basketInputSchema.safeParse(gate.body);
        if (!parsed.success) {
          return giftJson(
            request,
            { error: "invalid", fields: fieldErrors(parsed.error) },
            422
          );
        }
        const log = createRequestLogger({
          method: "POST",
          path: "/api/gift-a-smile/baskets",
        });
        log.set({ wishes: parsed.data.wishes.length });
        try {
          // The website sends a fresh token with every request, a repeat
          // of one press of Pay included.
          const human = await verifyTurnstileToken(
            parsed.data.turnstileToken,
            GIFT_TURNSTILE_ACTION,
            trustedClientIp(request) ?? null
          );
          if (!human) {
            return giftJson(
              request,
              {
                error: "invalid",
                fields: { turnstileToken: "The check failed; try again" },
              },
              422
            );
          }
          // A repeat gets the Basket it already made and holds nothing more.
          const result: CreateBasketResult =
            (parsed.data.clientKey
              ? await basketForClientKey({
                  ...parsed.data,
                  clientKey: parsed.data.clientKey,
                })
              : null) ?? (await createBasket(parsed.data));
          log.set({ outcome: result.kind });
          log.emit();
          if (result.kind === "closed") {
            return giftJson(request, { error: "closed" }, 403);
          }
          if (result.kind === "unavailable") {
            return giftJson(
              request,
              {
                error: "wishes_unavailable",
                unavailable: result.unavailable,
              },
              409
            );
          }
          if (result.kind === "key_reused") {
            return giftJson(request, { error: "client_key_reused" }, 409);
          }
          if (result.kind === "not_open") {
            // The page asks `GET baskets/:id` for what the payment did.
            return giftJson(
              request,
              {
                basketId: result.basketId,
                error: "basket_not_open",
                status: result.status,
              },
              409
            );
          }
          if (result.kind === "payment_unavailable") {
            return giftJson(request, { error: "payment_unavailable" }, 503);
          }
          return giftJson(
            request,
            {
              amount: result.amount,
              basketId: result.basketId,
              checkoutTimeoutSeconds: GIFT_CHECKOUT_TIMEOUT,
              currency: "INR",
              holdExpiresAt: result.holdExpiresAt,
              keyId: result.keyId,
              orderId: result.orderId,
            },
            201
          );
        } catch (error) {
          log.error(sanitizedError(error, "gift_basket_failed"));
          log.emit();
          return giftJson(request, { error: "unavailable" }, 500);
        }
      },
    },
  },
});
