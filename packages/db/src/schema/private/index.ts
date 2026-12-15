/**
 * Server-only tables. Keep this barrel out of `../index.ts`: drizzle-kit reads
 * the whole schema directory for migrations, but drizzle-zero reads only
 * `../index.ts`, so anything exported from here never reaches the browser.
 */
export * from "./donation-filings";
export * from "./email-batch-recipients";
export * from "./email-message";
export * from "./account-activity";
export * from "./consent";
export * from "./data-rights";
export * from "./nominee";
export * from "./email-suppression";
export * from "./esign";
export * from "./gowa-message";
export * from "./party-private";
export * from "./imports";
export * from "./held-notification";
export * from "./whatsapp-message";
export * from "./receipts";
export * from "./trustee-private";
export * from "./utilisation-certificates";
export * from "./oauth";
export * from "./two-factor";
export * from "./r2-backup";
export * from "./gift-a-smile";
