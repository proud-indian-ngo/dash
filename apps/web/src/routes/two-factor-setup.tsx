import { Button } from "@pi-dash/design-system/components/ui/button";
import { env } from "@pi-dash/env/web";
import type { Zero } from "@rocicorp/zero";
import { ZeroContext, useZero } from "@rocicorp/zero/react";
import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import * as z from "zod";

import { Loader } from "@/components/loader";
import { StandalonePage } from "@/components/shared/not-found-state";
import { TwoFactorEnrolment } from "@/components/two-factor/two-factor-enrolment";
import { ZeroInit } from "@/components/zero-init";
import { getCachedAuth, invalidateAuthCache } from "@/lib/auth-cache";
import { signOut } from "@/lib/sign-out";

// Outside the app layout, so its guard (which sends admins here until they
// turn on two-factor) never runs.
// biome-ignore assist/source/useSortedKeys: TanStack Router option order preserves route type inference.
export const Route = createFileRoute("/two-factor-setup")({
  validateSearch: z.object({ redirect: z.string().optional() }),
  beforeLoad: async ({ location }) => {
    const { permissions, session, twoFactorPending } = await getCachedAuth();
    if (!session) {
      throw redirect({ search: { redirect: location.href }, to: "/login" });
    }
    if (!twoFactorPending) {
      throw redirect({ to: "/" });
    }
    return { permissions, session };
  },
  head: () => ({
    meta: [{ title: `Two-factor authentication | ${env.VITE_APP_NAME}` }],
  }),
  component: TwoFactorSetupRoute,
});

function TwoFactorSetupRoute() {
  const { permissions, session } = Route.useRouteContext();
  const [zero, setZero] = useState<Zero>();

  // Zero runs here only so logging out clears this browser's synced data.
  return (
    <ZeroContext value={zero}>
      <ZeroInit
        onReady={setZero}
        permissions={permissions}
        role={session.user.role}
        userId={session.user.id}
      >
        {null}
      </ZeroInit>
      {zero ? (
        <TwoFactorSetupPage />
      ) : (
        <StandalonePage>
          <Loader />
        </StandalonePage>
      )}
    </ZeroContext>
  );
}

function TwoFactorSetupPage() {
  const zero = useZero();
  const navigate = useNavigate();
  const { redirect: target } = Route.useSearch();

  return (
    <StandalonePage>
      {/* Phones top-align it, as the sign-in pages do. */}
      <div className="flex w-full max-w-md flex-col gap-6 self-start pt-6 md:self-auto md:pt-0">
        <div className="flex flex-col gap-2">
          <h1 className="font-display text-2xl font-semibold">
            Turn on two-factor authentication
          </h1>
          <p className="text-muted-foreground text-sm">
            Admin accounts can change money, people and permissions, so they
            need a code from an authenticator app as well as a password. Set it
            up to open the dashboard.
          </p>
        </div>
        <TwoFactorEnrolment
          onDone={() => {
            // The layout reads the gate from the cached session, so drop it.
            invalidateAuthCache();
            navigate({
              href:
                target?.startsWith("/") && !target.startsWith("//")
                  ? target
                  : "/",
              replace: true,
            });
          }}
        />
        <Button onClick={() => signOut(zero)} type="button" variant="link">
          Log out
        </Button>
      </div>
    </StandalonePage>
  );
}
