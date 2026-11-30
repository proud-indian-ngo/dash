import { ArrowDown01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@pi-dash/design-system/components/ui/collapsible";
import {
  DATA_PROTECTION_CONTACT,
  PRIVACY_POLICY_URL,
} from "@pi-dash/shared/consent";

const LINK = "text-foreground underline underline-offset-4";

/**
 * The notice shown wherever someone agrees to it (DPDP Rule 3): a two-line
 * summary, and the itemised notice one tap away on the same page. The
 * privacy policy is the long form; a change here needs a new
 * CONSENT_NOTICE_VERSION.
 */
export function ConsentNotice() {
  return (
    <div className="text-muted-foreground flex flex-col gap-2 text-sm">
      <p>
        Proud Indian keeps your name, email and phone to run your volunteer
        account. You can see, correct or delete your data at any time.
      </p>
      <Collapsible>
        <CollapsibleTrigger className="group text-foreground inline-flex items-center gap-1 font-medium underline-offset-4 outline-none hover:underline focus-visible:underline">
          How we use your details
          <HugeiconsIcon
            className="size-3 transition-transform group-data-[panel-open]:rotate-180"
            icon={ArrowDown01Icon}
            strokeWidth={2}
          />
        </CollapsibleTrigger>
        <CollapsibleContent className="flex flex-col gap-2 pt-2">
          <p>
            Proud Indian, a charitable trust in Bengaluru, keeps your name,
            email, phone and password, and the teams, events, attendance and
            posts you add. We use them to run volunteering: sign-ups, reminders
            and records. Volunteer accounts are for people aged 18 and over.
            Your data is stored on servers in Germany and with the providers
            listed in our{" "}
            <a
              className={LINK}
              href={PRIVACY_POLICY_URL}
              rel="noopener"
              target="_blank"
            >
              privacy policy
            </a>
            .
          </p>
          <p>
            You can see, correct or delete your data, withdraw consent, or
            nominate someone to act for you. Change your choices in Settings, or
            write to {DATA_PROTECTION_CONTACT.name} at{" "}
            <a
              className={LINK}
              href={`mailto:${DATA_PROTECTION_CONTACT.email}`}
            >
              {DATA_PROTECTION_CONTACT.email}
            </a>
            , who can also send this notice in another Indian language. If our
            answer doesn't satisfy you, you can complain to the Data Protection
            Board of India.
          </p>
        </CollapsibleContent>
      </Collapsible>
    </div>
  );
}
