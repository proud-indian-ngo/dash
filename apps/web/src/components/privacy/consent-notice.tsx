import {
  DATA_PROTECTION_CONTACT,
  PRIVACY_POLICY_URL,
} from "@pi-dash/shared/consent";

/**
 * The short notice shown wherever someone agrees to it (DPDP Rule 3). The
 * privacy policy is the long form; a change here needs a new
 * CONSENT_NOTICE_VERSION.
 */
export function ConsentNotice() {
  return (
    <div className="text-muted-foreground flex flex-col gap-2 text-sm">
      <p>
        <span className="text-foreground font-medium">
          How we use your details.
        </span>{" "}
        Proud Indian, a charitable trust in Bengaluru, keeps your name, email,
        phone and password to run your volunteer account, along with the teams,
        events, attendance and posts you add. We use them to run volunteering:
        sign-ups, reminders and records. Volunteer accounts are for people aged
        18 and over. Your data is stored on servers in Germany and with the
        providers listed in our{" "}
        <a
          className="text-foreground underline underline-offset-4"
          href={PRIVACY_POLICY_URL}
          rel="noopener"
          target="_blank"
        >
          privacy policy
        </a>
        .
      </p>
      <p>
        You can see, correct or delete your data, withdraw consent, or nominate
        someone to act for you. Change your choices in Settings, or write to{" "}
        {DATA_PROTECTION_CONTACT.name} at{" "}
        <a
          className="text-foreground underline underline-offset-4"
          href={`mailto:${DATA_PROTECTION_CONTACT.email}`}
        >
          {DATA_PROTECTION_CONTACT.email}
        </a>
        , who can also send this notice in another Indian language. If our
        answer doesn't satisfy you, you can complain to the Data Protection
        Board of India.
      </p>
    </div>
  );
}
