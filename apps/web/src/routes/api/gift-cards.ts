import { generateGiftCardsPdf } from "@pi-dash/pdf/gift-cards.tsx";
import { GIFT_A_SMILE_PERMISSION } from "@pi-dash/shared/gift-a-smile";
import { todayInKolkata } from "@pi-dash/shared/income";
import { createFileRoute } from "@tanstack/react-router";
import { createRequestLogger } from "evlog";
import z from "zod";

import { assertServerPermission, requireSession } from "@/lib/api-auth";
import { cardsFor } from "@/lib/gift-a-smile/fulfilment";

const querySchema = z.object({
  campaignId: z.uuid(),
  neighbourhood: z.string().min(1).max(120),
});

/**
 * `GET /api/gift-cards?campaignId=&neighbourhood=`: the print-ready Cards of
 * one Neighbourhood, for a coordinator. Carries children's first names, so
 * it is never cached and never part of the public API.
 */
async function handleGiftCards(request: Request): Promise<Response> {
  const result = await requireSession(request);
  if (result.error) {
    return result.error;
  }
  try {
    await assertServerPermission(result.session, GIFT_A_SMILE_PERMISSION);
  } catch {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }
  const query = querySchema.safeParse(
    Object.fromEntries(new URL(request.url).searchParams)
  );
  if (!query.success) {
    return Response.json({ error: "Pick a Neighbourhood" }, { status: 400 });
  }
  const log = createRequestLogger({ method: "GET", path: "/api/gift-cards" });
  log.set({
    campaignId: query.data.campaignId,
    userId: result.session.user.id,
  });
  try {
    const { cards, title } = await cardsFor(
      query.data.campaignId,
      query.data.neighbourhood
    );
    log.set({ cards: cards.length });
    if (cards.length === 0) {
      return Response.json(
        { error: "No Cards to print for this Neighbourhood yet" },
        { status: 422 }
      );
    }
    const pdf = await generateGiftCardsPdf({
      cards,
      day: todayInKolkata(new Date()),
      neighbourhood: query.data.neighbourhood,
      title,
    });
    const slug = query.data.neighbourhood
      .toLowerCase()
      .replaceAll(/[^a-z0-9]+/g, "-")
      .replaceAll(/^-|-$/g, "");
    return new Response(new Uint8Array(pdf), {
      headers: {
        "Cache-Control": "private, no-store, max-age=0",
        "Content-Disposition": `attachment; filename="gift-a-smile-cards-${slug}.pdf"`,
        "Content-Type": "application/pdf",
        Vary: "Cookie",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    log.error(error instanceof Error ? error : String(error));
    return Response.json(
      { error: "The Cards could not be generated" },
      { status: 500 }
    );
  } finally {
    log.emit();
  }
}

export const Route = createFileRoute("/api/gift-cards")({
  server: { handlers: { GET: ({ request }) => handleGiftCards(request) } },
});
