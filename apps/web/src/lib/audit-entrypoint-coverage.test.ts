import { describe, expect, it } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

const AUDITED_SERVER_FUNCTIONS = [
  "submitConflictDeclarationFn",
  "submitSignedDeclarationFn",
  "startDscDeclarationSigningFn",
  "prepareCertificateFn",
  "discardCertificateFn",
  "cancelCertificateFn",
  "submitSignedCertificateFn",
  "recordCertificateCaFn",
  "startDscCertificateSigningFn",
  "sendMeetingNoticeFn",
  "decideAgendaItemFn",
  "markMeetingHeldFn",
  "generateMinutesFn",
  "submitSignedMinutesFn",
  "startDscSigningFn",
  "startDscMinutesSigningFn",
  "startDscEnrolmentFn",
  "recordHistoricalResolutionFn",
  "updateHistoricalResolutionFn",
  "deleteHistoricalResolutionFn",
  "withdrawCircularFn",
  "submitSignedCircularFn",
  "getCircularSigningCopyUrl",
  "getCircularEsignLinkFn",
  "collectCircularEsignaturesFn",
  "getMinutesEsignLinkFn",
  "collectMinutesEsignFn",
  "getDeclarationEsignLinkFn",
  "collectDeclarationEsignFn",
  "getCertificateEsignLinkFn",
  "collectCertificateEsignFn",
  "declareResolutionConflictFn",
  "objectToResolutionFn",
  "issueCircularFn",
  "closeFiscalYearFn",
  "postAuditedFiguresFn",
  "postOpeningBalancesFn",
  "postPendingFn",
  "reopenFiscalYearFn",
  "reverseAuditedFiguresFn",
  "reverseOpeningBalancesFn",
  "skipAuditedFiguresFn",
  "assignDonationCertificate",
  "createBankStatementImport",
  "createContributionImport",
  "createGovernanceDocument",
  "createGiveDoPayoutImport",
  "createRole",
  "createSocialApiTokenFn",
  "createEventSignupLinkFn",
  "createUserAdmin",
  "deleteProfilePicture",
  "finalizeProfilePictureUpload",
  "finalizeEventEditorUpload",
  "deleteRole",
  "deleteTemporaryUpload",
  "deleteUserAdmin",
  "deleteVendor",
  "deleteDonor",
  "deleteStatementLines",
  "discardDonationFiling",
  "emailDonationCertificates",
  "emailContributionReceipt",
  "sendContributionReceiptNow",
  "whatsappContributionReceipt",
  "findBankStatementMatches",
  "exportCaWorkbook",
  "prepareAuditPack",
  "exportDonationsReturn",
  "importPastRazorpayPayments",
  "issueContributionReceipts",
  "postEventRsvpPoll",
  "recordDonationFiling",
  "recheckGovernanceDocument",
  "resumeUserEmail",
  "revealBankAccount",
  "revealPartyIdentifier",
  "revealRequestPayout",
  "revealTrusteeKycFn",
  "revealVendorBankAccount",
  "reviewDonationCertificate",
  "confirmDonationPanMatches",
  "revokeSocialApiTokenFn",
  "reviewBankStatementImport",
  "reviewContributionImport",
  "runBankStatementImport",
  "runContributionImport",
  "runGiveDoPayoutImport",
  "saveDonor",
  "saveTrusteeFn",
  "deleteTrusteeFn",
  "saveVendor",
  "setUserBanAdmin",
  "setUserPasswordAdmin",
  "setRoleTwoFactor",
  "resetUserTwoFactorAdmin",
  "submitDonationFiling",
  "syncRazorpayNow",
  "triggerEventInterestExpiry",
  "triggerR2Cleanup",
  "setInitialPassword",
  "agreeToNoticeFn",
  "setConsentFn",
  "logDataRightsRequestFn",
  "closeDataRightsRequestFn",
  "exportMyDataFn",
  "deleteMyAccountFn",
  "saveMyNomineeFn",
  "triggerWhatsAppGroupScan",
  "updateRazorpaySettings",
  "updateRole",
  "updateStatementLine",
  "updateUserAdmin",
  "undoDonationFilingSubmission",
  "uploadDonationCertificates",
  "uploadPhotoToImmich",
  "voidContributionReceipt",
  "saveGiftCampaign",
  "setGiftWishlistOpen",
  "saveGiftItem",
  "deleteGiftItem",
  "saveGiftWish",
  "withdrawGiftWish",
  "closeGiftCampaign",
  "decideGiftMessage",
  "markGiftGroupBought",
  "markGiftHandedOver",
  "publishGiftResults",
  "sendGiftDeliveryNotes",
  "setGiftSubstituteNote",
  "untickGiftWishBought",
  "keepGiftAttention",
  "assignGiftAttention",
  "refundGiftAttention",
  "refundGiftWish",
  "checkGiftPaymentsNow",
  "decideGiftFundraiser",
  "cancelGiftBlock",
  "createGiftBlock",
  "createGiftInKindBlock",
  "setGiftBlockGreeting",
  "linkGiftBlockFundraiser",
  "recordGiftBlockTransfer",
  "revealGiftBlockPan",
  "confirmGiftWishImport",
  "addGiftPhoto",
  "approveGiftPhoto",
  "deleteGiftPhoto",
  "setGiftBlockLogo",
];

const EXEMPT_SERVER_FUNCTIONS = [
  // Unauthenticated sign-up: the verification link's own button.
  "confirmEmailVerification",
  "getPaymentGovernanceWarnings",
  "getMinutesUploadUrl",
  "getDeclarationUploadUrl",
  "getCertificateUploadUrl",
  "getSigningJobStatus",
  "getMyDscStatus",
  "getCircularSignUploadUrl",
  "archiveKalakritiGuardian",
  "getBankStatementSummary",
  "getContributionBankEvidence",
  "getContributionImport",
  "getGiveDoPayoutImport",
  "getContributionSettlementLock",
  "getDebitSuggestions",
  "getDonationFilingRows",
  "getGiftFiling",
  "getDonationsReturnReadiness",
  "getEventEditorUploadUrl",
  "getGovernanceUploadUrl",
  "getGrantAgreementUploadUrl",
  "getEventPhotoUploadUrl",
  "getKalakritiScorecardUploadUrl",
  "getMissingDonorDetails",
  "getDeliveryOverview",
  "getDeliveryPreview",
  "getPartyDetails",
  "getReimbursementPayout",
  "getProfilePictureUploadUrl",
  "getGiftImageUploadUrl",
  "getReceiptCandidates",
  "getReceiptContacts",
  "getRazorpaySettings",
  "getSigningServiceStatus",
  "getRequestUploadUrl",
  "getScheduledMessageUploadUrl",
  "getSettlementSummary",
  "getYearCloseChecklist",
  "getStatementLinkCandidates",
  "getTrusteeAccountOptions",
  "getTrusteeDetails",
  "getUnseenPayments",
  "getUserEmailSuppression",
  "getVendorDetails",
  "inviteKalakritiGuardian",
  "listNotificationDeliveries",
  "searchDebitMatches",
  "updateKalakritiGuardian",
  // Gift a Smile reads; the import preview checks a sheet and saves nothing.
  "getGiftCampaign",
  "listGiftWishes",
  "getGiftBuyingList",
  "getGiftHandoverList",
  "listGiftMessages",
  "listGiftAttention",
  "listGiftFundraisers",
  "listGiftBlocks",
  "previewGiftWishImport",
];

const CLASSIFIED_API_POST_FILES = [
  "routes/api/auth/$.ts",
  // Unauthenticated: Resend's signed webhook records bounces and complaints;
  // unsubscribe is authorised by the signed link in the email, not a session.
  "routes/api/email/unsubscribe.ts",
  "routes/api/email/webhook.ts",
  // Public checkout for proudindian.ngo: no session, so no actor to audit.
  // The Basket row records the donor's notice acceptance and the payment.
  "routes/api/gift-a-smile/baskets/$id/confirm.ts",
  "routes/api/gift-a-smile/baskets/$id/release.ts",
  "routes/api/gift-a-smile/baskets/index.ts",
  "routes/api/gift-a-smile/fundraisers/index.ts",
  "routes/api/gift-a-smile/handover-note.ts",
  "routes/api/jobs/$id/cancel.ts",
  "routes/api/jobs/$id/retry.ts",
  "routes/api/jobs/index.ts",
  "routes/api/log/ingest.ts",
  // MCP for assistants: its public tools read, and its sign-up is an
  // unauthenticated auth flow (assistants.md).
  "routes/api/mcp.ts",
  // Machine token API: posted is audited in its handler; notify only enqueues
  // a digest; runs stores the pipeline's own run report (scheduled-job telemetry).
  "routes/api/social/v1/notify.ts",
  "routes/api/social/v1/posted.ts",
  "routes/api/social/v1/runs.ts",
  // Webhook: verified by signature, outside the audit ledger; it stages the
  // payment and enqueues the import job, or enqueues the refund job.
  "routes/api/razorpay/webhook.ts",
  // DSC helper: authorised by the one-time job token; audited in its handler
  // in the name of the trustee who started the job.
  "routes/api/signing/$.ts",
  "routes/api/whatsapp/cloud/webhook.ts",
  "routes/api/whatsapp/webhook.ts",
  "routes/api/zero/mutate.ts",
  "routes/api/zero/query.ts",
];
const AUDITED_API_MARKERS: Record<string, string[]> = {
  "routes/api/auth/$.ts": [
    "runSessionAuditedAction",
    "getAuditedAuthAction",
    "getAuditedAuthChangedFields",
  ],
  "routes/api/jobs/$id/cancel.ts": ["runSessionAuditedAction"],
  "routes/api/jobs/$id/retry.ts": ["runSessionAuditedAction"],
  "routes/api/jobs/index.ts": ["runSessionAuditedAction"],
  "lib/social-api/posted.ts": ["runAuditedAction", "social.posted.record"],
  "lib/governance/signing-jobs.ts": [
    "runAuditedAction",
    "circular.sign",
    "meeting.sign_minutes",
    "governance.sign_declaration",
  ],
  "routes/api/zero/mutate.ts": [
    "runZeroAuditedMutation",
    "tx.mutate.auditLog.insert",
  ],
};
const POST_API_ROUTE_PATTERN = /\bPOST:\s*(async\s*)?\(/;
const POST_SERVER_FUNCTION_PATTERN =
  /export const (\w+) = createServerFn\(\{ method: "POST" \}\)/g;
const compareStrings = (left: string, right: string) =>
  left.localeCompare(right);

function listTypeScriptFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      return listTypeScriptFiles(path);
    }
    return entry.name.endsWith(".ts") ? [path] : [];
  });
}

describe("audit entrypoint coverage", () => {
  it("classifies every POST server function", () => {
    const directory = join(import.meta.dirname, "../functions");
    const discovered = listTypeScriptFiles(directory).flatMap((path) => {
      const source = readFileSync(path, "utf8");
      return Array.from(
        source.matchAll(POST_SERVER_FUNCTION_PATTERN),
        (match) => match[1]
      ).filter((name): name is string => name !== undefined);
    });

    expect(discovered.sort(compareStrings)).toEqual(
      [...AUDITED_SERVER_FUNCTIONS, ...EXEMPT_SERVER_FUNCTIONS].sort(
        compareStrings
      )
    );
  });

  it("keeps every audited server function inside the shared runner", () => {
    const directory = join(import.meta.dirname, "../functions");
    const audited = new Set(AUDITED_SERVER_FUNCTIONS);
    const discovered = new Set<string>();

    for (const path of listTypeScriptFiles(directory)) {
      const source = readFileSync(path, "utf8");
      for (const match of source.matchAll(POST_SERVER_FUNCTION_PATTERN)) {
        const [, name] = match;
        if (!(name && audited.has(name))) {
          continue;
        }
        const start = match.index;
        const nextExport = source.indexOf("\nexport const ", start + 1);
        const block = source.slice(
          start,
          nextExport === -1 ? undefined : nextExport
        );
        expect(block).toContain("runSessionAuditedAction");
        discovered.add(name);
      }
    }

    expect([...discovered].sort(compareStrings)).toEqual(
      [...AUDITED_SERVER_FUNCTIONS].sort(compareStrings)
    );
  });

  it("classifies every POST API route", () => {
    const srcDirectory = join(import.meta.dirname, "..");
    const directory = join(srcDirectory, "routes/api");
    const discovered = listTypeScriptFiles(directory)
      .filter((path) => !path.endsWith(".test.ts"))
      .filter((path) => POST_API_ROUTE_PATTERN.test(readFileSync(path, "utf8")))
      .map((path) => relative(srcDirectory, path));

    expect(discovered.sort(compareStrings)).toEqual(
      [...CLASSIFIED_API_POST_FILES].sort(compareStrings)
    );
  });

  it("keeps selected authenticated API routes inside audit boundaries", () => {
    const srcDirectory = join(import.meta.dirname, "..");
    for (const [relativePath, markers] of Object.entries(AUDITED_API_MARKERS)) {
      const source = readFileSync(join(srcDirectory, relativePath), "utf8");
      for (const marker of markers) {
        expect(source).toContain(marker);
      }
    }
  });
});
