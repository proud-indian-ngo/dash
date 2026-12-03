# Finance: grants

> **Load when**: grants, CSR or specific-grant agreements, tranches, grant budgets, utilisation, utilisation certificates, linking contributions to a grant.
> **Related**: `finance-and-programmes.md`, `finance-income.md`, `finance-books.md`, `file-uploads.md`

Finance → Grants tracks each CSR or specific-grant agreement over income and expense already recorded. A grant never posts and is never a fund: the money stays in the General Fund (founder decision; question 10 in [finance-ledger-cutover.md](finance-ledger-cutover.md)). Reading needs `finance.view`; writing needs `finance.manage`.

## The grant

The table is `grant_agreement` because `GRANT` is reserved in SQL.

- A grant funds one project, and a project's grants never overlap in time (founder decision), so spend splits between them by date. An exclusion constraint in a custom migration enforces it. A project with a grant can't change programme.
- The signed agreement is one file ([file-uploads](file-uploads.md)).
- A grant with linked contributions or certificates can't be deleted, and its grantor, programme and project can't change while contributions are linked.

## Tranches and received money

Tranches are the expected schedule only. Money received is the contributions linked to the grant, never a separate entry; a gift counts towards one grant, so the link is a column on `contribution`, not a join table.

- Only the grantor's monetary, unreversed money on the grant's programme and project can link; composite foreign keys and checks refuse anything else.
- A receipt dated inside one of the project's grant periods links only to that grant; one outside every period (an advance or a late tranche) may link to any of them.
- A linked contribution's donor and project can't change until finance unlinks it. Removing a tranche keeps its contributions on the grant.

## Budget

One amount per expense head, over the same budgetable heads as [Budgets](finance-and-programmes.md#budgets). ₹0 is a budget; a blank head has none. Overspend shows in red only.

## Utilisation

Actuals are never stored; they are computed for a date range and laid out GFR 12-A style (`packages/shared/src/grants.ts`).

- Received is gross, by received date, and follows the contribution's current status: a gift later reversed drops out of every range, including ranges already reported.
- Spent is cash expense only (in-kind excluded) on the grant's project, by economic date within the grant's period. A reversal counts on its own date, so a void after the period takes the spend off a later range, never an earlier one.
- Every figure is dated, so one range's closing unspent is the next range's brought forward.
- Event spend counts when the event names the grant's project, which only finance sets. Changing an event's project after its expenses post reposts them, except in a closed year or under a certificate (see [Lock and drift](#lock-and-drift)).

## Utilisation certificates

A certificate covers any period within the grant. No law requires the trust to issue one or a CA's certificate: CSR Rule 4(5) puts certifying on the company, which asks for them by contract.

- **Prepare**: a grant's live certificates never overlap. Finance enters interest earned, which the books don't separate; earlier certificates' interest is brought forward. Preparing freezes the figures into a snapshot, gives it a gap-free number per financial year and stores the PDF, in one transaction. CSR-1 registration is required for CSR grants.
- **Sign**: the Head of the Organisation (Managing Trustee), then the Chief Finance Officer (Treasurer, or the Joint Managing Trustee while no other trustee is), fixed at preparing. One person can't hold both, and each must still hold the office when signing. Signers use the DSC helper, Acrobat or [Aadhaar eSign](governance-resolutions.md#aadhaar-esign); eSign invitations lapse after 30 days, and the certificate is then withdrawn and prepared again. Signers need no finance permission.
- **Long-term copy**: once both have signed, the latest copy gets one as a passed circular does ([long-term copies](governance-resolutions.md#long-term-copies)).
- **CA**: when the agreement needs one (frozen at preparing), finance records the UDIN and the CA's document to make it final; otherwise both signatures do.
- **Vault**: becoming final files the signed copy in the governance vault. Cancelled before final, it is never filed; after, it stays with a note.
- **Withdraw**: discard before the first signature, cancel with a reason after; both keep the number.

### Lock and drift

A live certificate holds its grant's figures up to its end. Changes that would move a figure in its period (linking, unlinking or editing a contribution received by then, moving an event's project, changing the grant's project or dates) are refused, naming the certificate. What still changes it (a gift reversed by its gateway, spend posted or reposted inside the period) is flagged as changed since signing and blocks further signing.

Advances and commitments are not separated.
