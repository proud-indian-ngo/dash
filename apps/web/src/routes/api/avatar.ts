import { createHash } from "node:crypto";

import { Avatar, Style } from "@dicebear/core";
import cameo from "@dicebear/styles/cameo.json";
import { db } from "@pi-dash/db";
import { env } from "@pi-dash/env/server";
import { createFileRoute } from "@tanstack/react-router";

import { requireSession } from "@/lib/api-auth";

const CAMEO = new Style(cameo);

// Each avatar sits on a light tint of its own body colour, so it reads as a
// filled disc inside the Avatar ring rather than a figure on a blank circle.
const CAMEO_PALETTES = cameo.colors.body.values.map((body) => {
  const channels = [1, 3, 5].map((i) =>
    Number.parseInt(body.slice(i, i + 2), 16)
  );
  const background = channels
    .map((channel) =>
      Math.round(channel + (255 - channel) * 0.8)
        .toString(16)
        .padStart(2, "0")
    )
    .join("");
  return { background: `#${background}`, body };
});

const AVATAR_CACHE_CONTROL = "private, max-age=300";

const hashSha256 = (value: string): string =>
  createHash("sha256").update(value).digest("hex");

// Rendered in-process: proxying api.dicebear.com from one server IP hits its
// PNG rate limit (429) whenever a page lists many members. No third party
// sees the email (DPDP minimisation), so Gravatar is not consulted either.
const renderAvatar = (normalizedEmail: string): string => {
  const seed = hashSha256(`${env.AVATAR_FALLBACK_SEED}:${normalizedEmail}`);
  // The modulo keeps the index in range.
  const palette = CAMEO_PALETTES[
    Number.parseInt(seed.slice(0, 8), 16) % CAMEO_PALETTES.length
  ] as (typeof CAMEO_PALETTES)[number];
  return new Avatar(CAMEO, {
    backgroundColor: palette.background,
    bodyColor: palette.body,
    seed,
  }).toString();
};

interface AvatarUser {
  email: string;
}

interface AvatarSession {
  user: { id: string };
}

export interface AvatarHandlerDeps {
  findUser: (userId: string) => Promise<AvatarUser | undefined>;
  requireSession: (
    request: Request
  ) => Promise<{ session: AvatarSession } | { error: Response }>;
}

const defaultHandlerDeps: AvatarHandlerDeps = {
  findUser: (userId) =>
    db.query.user.findFirst({
      columns: { email: true },
      where: (table, { eq }) => eq(table.id, userId),
    }),
  requireSession,
};

export async function handleAvatarRequest(
  request: Request,
  deps = defaultHandlerDeps
): Promise<Response> {
  const authResult = await deps.requireSession(request);
  if ("error" in authResult) {
    return authResult.error;
  }

  const userId = new URL(request.url).searchParams.get("userId")?.trim();
  if (!userId || userId.length > 128) {
    return Response.json({ error: "Missing userId" }, { status: 400 });
  }

  const avatarUser = await deps.findUser(userId);
  if (!avatarUser) {
    return Response.json({ error: "Avatar not found" }, { status: 404 });
  }
  return new Response(renderAvatar(avatarUser.email.trim().toLowerCase()), {
    headers: {
      "Cache-Control": AVATAR_CACHE_CONTROL,
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Content-Type": "image/svg+xml",
      Vary: "Cookie",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export const Route = createFileRoute("/api/avatar")({
  server: {
    handlers: {
      GET: async ({ request }) => handleAvatarRequest(request),
    },
  },
});
