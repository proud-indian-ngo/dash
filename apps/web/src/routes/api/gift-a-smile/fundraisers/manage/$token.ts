import { createFileRoute } from "@tanstack/react-router";
import { createRequestLogger } from "evlog";

import { fieldErrors } from "@/lib/gift-a-smile/checkout";
import {
  fundraiserPatchSchema,
  managedFundraiser,
  patchManagedFundraiser,
} from "@/lib/gift-a-smile/fundraisers";
import {
  giftJson,
  giftMethodNotAllowed,
  giftPreflight,
  giftRateLimited,
  giftWriteBody,
} from "@/lib/gift-a-smile/public-api";
import { sanitizedError } from "@/lib/safe-errors";

const METHODS = "GET, PATCH, OPTIONS";
const PER_MINUTE = 30;
const TOKEN = /^[\w-]{20,100}$/;

function failed(request: Request, method: string, error: unknown): Response {
  // The path is logged without the token: it is the organiser's key.
  const log = createRequestLogger({
    method,
    path: "/api/gift-a-smile/fundraisers/manage/:token",
  });
  log.error(sanitizedError(error, "gift_fundraiser_manage_failed"));
  log.emit();
  return giftJson(request, { error: "unavailable" }, 500);
}

/**
 * `GET` and `PATCH /api/gift-a-smile/fundraisers/manage/:token`: the
 * organiser's page. The emailed token is the only credential; the first
 * `GET` confirms the email address. Neither answers with an email, a phone
 * or an amount. Outside the audit ledger: the organiser has no account.
 */
export const Route = createFileRoute(
  "/api/gift-a-smile/fundraisers/manage/$token"
)({
  server: {
    handlers: {
      ANY: ({ request }) => giftMethodNotAllowed(request, METHODS),
      GET: async ({ params, request }) => {
        const limited = giftRateLimited(request, "manage", PER_MINUTE);
        if (limited) {
          return limited;
        }
        try {
          const fundraiser = TOKEN.test(params.token)
            ? await managedFundraiser(params.token)
            : null;
          return fundraiser
            ? giftJson(request, fundraiser)
            : giftJson(request, { error: "not_found" }, 404);
        } catch (error) {
          return failed(request, "GET", error);
        }
      },
      OPTIONS: ({ request }) => giftPreflight(request, METHODS),
      PATCH: async ({ params, request }) => {
        const gate = await giftWriteBody(request, "manage", PER_MINUTE);
        if ("response" in gate) {
          return gate.response;
        }
        const parsed = fundraiserPatchSchema.safeParse(gate.body);
        if (!parsed.success) {
          return giftJson(
            request,
            { error: "invalid", fields: fieldErrors(parsed.error) },
            422
          );
        }
        try {
          const fundraiser = TOKEN.test(params.token)
            ? await patchManagedFundraiser(params.token, parsed.data)
            : null;
          if (fundraiser === null) {
            return giftJson(request, { error: "not_found" }, 404);
          }
          return fundraiser === "closed"
            ? giftJson(request, { error: "closed" }, 409)
            : giftJson(request, fundraiser);
        } catch (error) {
          return failed(request, "PATCH", error);
        }
      },
    },
  },
});
