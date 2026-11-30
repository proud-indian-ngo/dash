import { env } from "@pi-dash/env/web";
import { createFileRoute } from "@tanstack/react-router";

import { PrivacySection } from "@/components/settings/sections/privacy-section";
import { SettingsPage } from "@/components/settings/settings-layout";
import { getMyConsents } from "@/functions/consent";
import { getSettingsSection } from "@/lib/settings-sections";

const PATH = "/settings/privacy";

// biome-ignore assist/source/useSortedKeys: TanStack Router option order preserves route type inference.
export const Route = createFileRoute("/_app/settings/privacy")({
  loader: () => getMyConsents(),
  head: () => ({
    meta: [
      {
        title: `${getSettingsSection(PATH).label} · Settings | ${env.VITE_APP_NAME}`,
      },
    ],
  }),
  component: PrivacySettingsPage,
});

function PrivacySettingsPage() {
  const consents = Route.useLoaderData();
  return (
    <SettingsPage path={PATH}>
      <PrivacySection consents={consents} />
    </SettingsPage>
  );
}
