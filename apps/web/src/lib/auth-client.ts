import { oauthProviderClient } from "@better-auth/oauth-provider/client";
import type { auth } from "@pi-dash/auth";
import {
  adminClient,
  inferAdditionalFields,
  twoFactorClient,
} from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";

export const authClient = createAuthClient({
  plugins: [
    inferAdditionalFields<typeof auth>(),
    adminClient(),
    // The login form shows the code step itself when sign-in answers with
    // `twoFactorRedirect`, so the page keeps its redirect and OAuth query.
    twoFactorClient(),
    // Sends the signed OAuth query from the login and consent pages, so an
    // assistant's connect flow continues after sign-in (assistants.md).
    oauthProviderClient(),
  ],
});
