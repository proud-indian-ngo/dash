import { createFileRoute, Outlet } from "@tanstack/react-router";

import { assertPermission } from "@/lib/route-guards";

export const Route = createFileRoute("/_app/gift-a-smile")({
  beforeLoad: ({ context }) => assertPermission(context, "gift_a_smile.manage"),
  component: () => <Outlet />,
});
