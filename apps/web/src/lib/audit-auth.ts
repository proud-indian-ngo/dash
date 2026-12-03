const AUDITED_AUTH_ACTIONS: Record<string, string> = {
  "/change-password": "account.password.change",
  // Allowing (or refusing) an assistant access to the account.
  "/oauth2/consent": "account.oauth.consent",
  "/sign-out": "account.sign_out",
  // Two-factor with a session: setup (new secret and backup codes), the code
  // that turns it on, new backup codes, and turning it off. The sign-in step
  // has no session yet, so it stays an unauthenticated auth flow.
  "/two-factor/disable": "account.two_factor.disable",
  "/two-factor/enable": "account.two_factor.setup",
  "/two-factor/generate-backup-codes": "account.two_factor.backup_codes",
  "/two-factor/verify-totp": "account.two_factor.enable",
  "/update-user": "account.profile.update",
};

const AUTH_CHANGED_FIELDS: Record<string, string[]> = {
  "/change-password": ["password"],
  "/oauth2/consent": ["oauthConsent"],
  "/sign-out": ["session"],
  "/two-factor/disable": ["twoFactor"],
  "/two-factor/enable": ["twoFactor"],
  "/two-factor/generate-backup-codes": ["twoFactor"],
  "/two-factor/verify-totp": ["twoFactor"],
  "/update-user": ["profile"],
};

export function getAuditedAuthAction(path: string): string | undefined {
  return AUDITED_AUTH_ACTIONS[path];
}

export function getAuditedAuthChangedFields(path: string): string[] {
  return AUTH_CHANGED_FIELDS[path] ?? [];
}
