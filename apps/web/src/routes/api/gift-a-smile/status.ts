import { createFileRoute } from "@tanstack/react-router";

import {
  giftMethodNotAllowed,
  giftPreflight,
  handleGiftRead,
} from "@/lib/gift-a-smile/public-api";

const METHODS = "GET, OPTIONS";

export const Route = createFileRoute("/api/gift-a-smile/status")({
  server: {
    handlers: {
      ANY: ({ request }) => giftMethodNotAllowed(request, METHODS),
      GET: ({ request }) => handleGiftRead(request, "status"),
      OPTIONS: ({ request }) => giftPreflight(request, METHODS),
    },
  },
});
