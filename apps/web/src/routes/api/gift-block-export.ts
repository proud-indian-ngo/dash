import { GIFT_A_SMILE_PERMISSION } from "@pi-dash/shared/gift-a-smile";
import { createFileRoute } from "@tanstack/react-router";
import z from "zod";

import { assertServerPermission, requireSession } from "@/lib/api-auth";
import { blockExport } from "@/lib/gift-a-smile/blocks";

const querySchema = z.object({ blockId: z.uuid() });

/**
 * `GET /api/gift-block-export?blockId=`: a company's Block as a CSV for its
 * CSR file, for a coordinator. Public facts and prices only.
 */
async function handleBlockExport(request: Request): Promise<Response> {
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
  const exported = query.success ? await blockExport(query.data.blockId) : null;
  if (!exported) {
    return Response.json({ error: "Block not found" }, { status: 404 });
  }
  const name = exported.companyName.replace(/[^\w]+/g, "-").toLowerCase();
  return new Response(exported.csv, {
    headers: {
      "Cache-Control": "no-store",
      "Content-Disposition": `attachment; filename="gift-a-smile-${name}.csv"`,
      "Content-Type": "text/csv; charset=utf-8",
    },
  });
}

export const Route = createFileRoute("/api/gift-block-export")({
  server: { handlers: { GET: ({ request }) => handleBlockExport(request) } },
});
