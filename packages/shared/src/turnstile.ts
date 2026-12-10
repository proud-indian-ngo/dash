/** Turnstile action per gated Better Auth endpoint; siteverify rejects a token minted for another one. */
export const TURNSTILE_ACTIONS = {
  "/request-password-reset": "password-reset",
  "/sign-in/email": "login",
  "/sign-up/email": "signup",
} as const;

export type TurnstileAction =
  (typeof TURNSTILE_ACTIONS)[keyof typeof TURNSTILE_ACTIONS];

/** The website's Gift a Smile forms; its widget mints every token with this action. */
export const GIFT_TURNSTILE_ACTION = "gift-a-smile";
