# Governance: compliance, declarations and policies

> **Load when**: compliance calendar, filing due dates, Form 112, ITR-7, Forms 113 and 114, TDS return, 80G or 12AB renewal, trustee term end item, compliance reminders, closing an item with evidence, annual approvals pack, Form 109 accumulation, declaration of interests, related party, payment warning, policy register, policy acknowledgement, accept policies gate, child safeguarding, "Works with children".
> **Related**: `governance.md` (register, vault, registrations), `governance-resolutions.md`, `finance-receipts-and-returns.md` (the donations return), `teams-and-events.md`, `vendor-payments.md`

## Calendar

- Items and due dates are code (`packages/shared/src/compliance.ts`). An 80G or 12AB renewal is due 183 days before expiry, the last day the Act allows an application. Form 109 is due 31 August, two months before the income-tax return.
- Templates are ensured by key on every server start. The app changes only their owner and whether they're on, so those edits survive a deploy.
- Generated items carry a source key, so the daily job never duplicates one. For the same reason a template item can't be edited or deleted (the job would recreate it); mark it not needed instead.
- Closing an item needs a vault document as evidence, or a reason when not needed. Items backed by a resolution template open a circular and close with the passed resolution as evidence.

## Declarations of interests

- Once a financial year, each trustee in office declares the people and organisations they or a relative are connected to that deal or may deal with the trust (clause 5.3), and signs it with DSC or Aadhaar eSign. The auditor's related-party disclosures and the payment warning rely on it, and a click proves only a session.
- Each declaration is its own row; the last signed one per trustee and year counts. Declaring again replaces only an unsigned one, so a signed one stays in force until its successor is signed. Declarations confirmed by a click before signatures were required stay in force; the next one is signed.
- Only the trustee it belongs to signs, by the same methods and checks as minutes ([meetings](governance-meetings.md#minutes)).
- **Payment warning**: a vendor payment warns approvers when the vendor's name matches a trustee in office on the invoice date (clause 7.24 allows trustees expenses only) or a party in a trustee's declaration for that year. Names are normalised (`paymentWarnings` in `packages/shared/src/declarations.ts`). It warns and never blocks, because a name match isn't proof.

## Policy register

- Policy versions are approved vault documents and never change; each takes effect after the one before.
- Who a keyed policy is for never changes, since its gate (children's events for child safeguarding) ignores audience while the acknowledgement prompt follows it.

### Accepting policies

- Anyone with an unacknowledged version in force meant for them is sent to `/accept-policies` before the rest of the dashboard. Kalakriti's `external_user` accounts are left out, as they are from the register's "everyone".
- The `_app` layout's `beforeLoad` redirects using a flag read with the session, so a page load never shows the dashboard first; mid-session `PolicyGate` watches the same rule through Zero. Accepting clears the cached session before redirecting, or the guard would loop.
- It is a gate in the app only: mutators and API routes don't check it. Policy documents are served by `/api/attachments`, outside `_app`.

### Child-safeguarding gate

- Once a version of the child-safeguarding policy is in force, anyone who hasn't acknowledged it can't join an event with children (Kalakriti events, or a team marked as working with children) by any path: joining, interest, lead approval or adding, Kalakriti enrolment or assignment, or a WhatsApp RSVP. With no version in force, nothing is gated.
- Every path checks on the server (`packages/zero/src/mutators/safeguarding.ts`, and `safeguardingBlocks` for the RSVP), so a new join path must call it too.
- Not gated: sign-up through an event registration link (the volunteer accepts the policy on opening the dashboard), volunteers carried into recurring occurrences, and Kalakriti local volunteers without accounts.
