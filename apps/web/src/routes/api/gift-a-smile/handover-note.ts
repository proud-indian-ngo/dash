import { createFileRoute } from "@tanstack/react-router";

import { isBasketId } from "@/lib/gift-a-smile/checkout";
import {
  optOutOfHandoverNote,
  validHandoverNoteLink,
} from "@/lib/gift-a-smile/fulfilment";
import { giftRateLimited } from "@/lib/gift-a-smile/public-api";

const PER_MINUTE = 20;

/** A small page of our own: no script, no outside resource, never cached. */
function page(title: string, body: string, status = 200): Response {
  return new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title></head><body style="font-family:system-ui,sans-serif;max-width:32rem;margin:4rem auto;padding:0 1rem;line-height:1.5"><h1 style="font-size:1.25rem">${title}</h1>${body}</body></html>`,
    {
      headers: {
        "Cache-Control": "no-store",
        "Content-Type": "text/html; charset=utf-8",
        "Referrer-Policy": "no-referrer",
      },
      status,
    }
  );
}

const notFound = () =>
  page(
    "This link does not work",
    "<p>Open the link from your email again.</p>",
    404
  );

/** The Basket a link names, when its key matches. */
function linked(request: Request): string | null {
  const url = new URL(request.url);
  const basketId = url.searchParams.get("b") ?? "";
  const token = url.searchParams.get("t") ?? "";
  return isBasketId(basketId) && validHandoverNoteLink(basketId, token)
    ? basketId
    : null;
}

/**
 * `/api/gift-a-smile/handover-note?b=<basket>&t=<key>`: the link in a
 * donor's confirmation for saying no to the note after the handover. GET
 * only asks, so a mail scanner that opens the link changes nothing; the
 * button's POST records the no. Authorised by the key in the link, outside
 * the audit ledger: the Basket's row is the record.
 */
export const Route = createFileRoute("/api/gift-a-smile/handover-note")({
  server: {
    handlers: {
      GET: ({ request }) => {
        const limited = giftRateLimited(request, "handover-note", PER_MINUTE);
        if (limited) {
          return limited;
        }
        if (!linked(request)) {
          return notFound();
        }
        return page(
          "The note after the handover",
          '<p>After the gifts are handed over, Proud Indian sends you one note with group photos of the day, by email, and on WhatsApp if you asked for that.</p><form method="post"><button type="submit" style="font:inherit;padding:.5rem 1rem">Do not send it to me</button></form>'
        );
      },
      POST: async ({ request }) => {
        const limited = giftRateLimited(request, "handover-note", PER_MINUTE);
        if (limited) {
          return limited;
        }
        const basketId = linked(request);
        if (!basketId) {
          return notFound();
        }
        await optOutOfHandoverNote(basketId);
        return page(
          "You will not get the note",
          "<p>We have recorded your choice. Thank you for your gift.</p>"
        );
      },
    },
  },
});
