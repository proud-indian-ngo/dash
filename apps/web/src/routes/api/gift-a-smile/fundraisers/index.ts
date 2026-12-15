import { GIFT_TURNSTILE_ACTION } from "@pi-dash/shared/turnstile";
import { createFileRoute } from "@tanstack/react-router";
import { createRequestLogger } from "evlog";

import { trustedClientIp } from "@/lib/client-ip";
import { fieldErrors } from "@/lib/gift-a-smile/checkout";
import {
  createFundraiser,
  fundraiserInputSchema,
} from "@/lib/gift-a-smile/fundraisers";
import {
  giftJson,
  giftMethodNotAllowed,
  giftPreflight,
  giftWriteBody,
} from "@/lib/gift-a-smile/public-api";
import { sanitizedError } from "@/lib/safe-errors";
import { verifyTurnstileToken } from "@/lib/turnstile";

const METHODS = "POST, OPTIONS";
const PER_MINUTE = 5;

/**
 * `POST /api/gift-a-smile/fundraisers`: someone starts a Fundraiser. It is
 * created unconfirmed and the organiser is emailed the management link; 202
 * because nothing is public until they confirm and a coordinator approves.
 * No session and outside the audit ledger: the row is the record.
 */
export const Route = createFileRoute("/api/gift-a-smile/fundraisers/")({
  server: {
    handlers: {
      ANY: ({ request }) => giftMethodNotAllowed(request, METHODS),
      OPTIONS: ({ request }) => giftPreflight(request, METHODS),
      POST: async ({ request }) => {
        const gate = await giftWriteBody(request, "fundraisers", PER_MINUTE);
        if ("response" in gate) {
          return gate.response;
        }
        const parsed = fundraiserInputSchema.safeParse(gate.body);
        if (!parsed.success) {
          return giftJson(
            request,
            { error: "invalid", fields: fieldErrors(parsed.error) },
            422
          );
        }
        const log = createRequestLogger({
          method: "POST",
          path: "/api/gift-a-smile/fundraisers",
        });
        try {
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
          const outcome = await createFundraiser(parsed.data);
          log.set({ outcome });
          log.emit();
          return outcome === "closed"
            ? giftJson(request, { error: "closed" }, 403)
            : giftJson(request, { status: "unconfirmed" }, 202);
        } catch (error) {
          log.error(sanitizedError(error, "gift_fundraiser_failed"));
          log.emit();
          return giftJson(request, { error: "unavailable" }, 500);
        }
      },
    },
  },
});
