// biome-ignore-all lint/style/useFilenamingConvention: TanStack dynamic route parameters use $ in filenames.
import { createFileRoute } from "@tanstack/react-router";

import { handleGiftImage } from "@/lib/gift-a-smile/images";

export const Route = createFileRoute("/api/gift-a-smile/photos/$id")({
  server: {
    handlers: {
      GET: ({ params, request }) =>
        handleGiftImage(request, "photo", params.id),
    },
  },
});
