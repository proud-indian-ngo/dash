# Governance

> **Load when**: trustee register, offices and terms, deed versions, governance documents vault, organisation registrations, signing service (pyHanko), circular resolutions, meetings, DSC, compliance calendar, conflict of interest, policy register, safeguarding.
> **Related**: `authorization.md`, `file-uploads.md`, `notifications.md`, `jobs.md`, `finance-and-programmes.md`

## Goals

Proud Indian is a public charitable trust under deed Doc. No. 864, Book IV, 2018-19, registered at the Shivajinagar (Indiranagar) Sub-Registrar on 16-03-2019. Bengaluru has no Charity Commissioner, so the deed alone governs Board decisions. Board records lived in Word files, emails and scans, and the 07-12-2025 resolution claimed a quorum it did not have.

The aim is one place that holds the trustee register, deeds and registrations, runs circulars and meetings by the deed's rules, gets decisions signed by DSC, and drives a compliance calendar with evidence.

## Decisions

| Decision | Choice | Why |
|---|---|---|
| Voters | Only trustees with a current term. A trustee may link to a user account | The deed counts trustees in office |
| Permissions | View, manage (the secretary; admins and finance admins hold it) and an audited KYC reveal. No new role | Duties sit on top of existing roles |
| Deed rules | Dated deed versions; each decision is checked against the version in force on its date | Amendments must not rewrite history |
| Pass rule | Majority of trustees in office at issue; two-thirds for an amendment, unanimity of the others for removal | Clauses 4.18, 9.3, 7.12 |
| Numbering | Per financial year, assigned on pass: `PI/TR/2026-27/NNN` | Continues the paper series |
| Immutability | Decided resolutions never change; a new one amends or rescinds. An issued circular is withdrawn and reissued. Only a paper resolution recorded as history can be corrected | Signatures cover a fixed revision |
| Signing | DSC through the KeySeal helper, or Acrobat download and upload. Or, chosen per document, Aadhaar eSign through Leegality ([resolutions](governance-resolutions.md#aadhaar-esign)). A pyHanko sidecar checks every signature | Every trustee has a HyperSecu HYP2003 on Windows or Mac; eSign needs only an Aadhaar-linked phone |
| Vote confirmation | Signing or objecting needs a recent sign-in | Shared laptops must not vote |
| Finance | No trustee tier in approvals. A payment to a trustee or a declared related party warns ([declarations](governance-compliance.md#declarations-of-interests)) | Clause 7.24 |

Personal declarations stay separate from board-wide access because a manager can also be a trustee. Trustees without view access still see their own meetings and resolutions; Zero query predicates enforce this, and client-side subscription gating only avoids unused work.

## Deed rules (version 1)

| Clause | Rule | Enforcement |
|---|---|---|
| 4.4, 4.5 | Co-Founders who are Managing (MT) or Joint Managing Trustee (JMT) serve for life; others 3 years unless reappointed; MT and JMT together may co-opt for up to 3 years | Term end dates and bases |
| 4.12, 4.14 | 2 to 9 trustees; below 2 only vacancies may be filled | Register warnings |
| 4.15, 5.3 | Quorum 5 present and voting including the MT; conflicted trustees neither vote nor count | Quorum warning; per item at meetings |
| 4.16, 4.19 | Officers: President (chairs), Vice President, Secretary, Treasurer; 7 days' notice with agenda | Notice check |
| 4.17 | Simple majority; Chairman's casting vote | Casting vote for the chair |
| 4.18 | Circular issued by the MT to all, signed by a majority, noted at the next meeting | Issue restricted to the MT |
| 4.20, 4.22, 4.23 | Absentee written views count; the chair signs minutes; absence without leave ends a term | Meetings |
| 4.24 | New trustees accept in writing | Acceptance document on the term |
| 7.12 | Removal by unanimous vote of the others after a hearing, reasons in writing | Removal template |
| 7.24 | No remuneration, only expenses | Finance warning |
| 9.3 | Amendment by two-thirds with the Income-tax Commissioner's prior approval | Template threshold |

The pending amendment sets quorum to half the trustees in office with a floor of two, lets the JMT issue circulars when the MT cannot, allows email circulation and e-signatures, and counts video attendance. It becomes version 2 when the registered deed is uploaded. A registered amendment starts from the rules of the version before and must take effect after it.

## Trustee register

- PAN, Aadhaar and contact details live in the `private` schema so Zero never syncs them.
- Who held which term and office on a date, the warnings and the quorum live in `packages/shared/src/governance.ts`, so the pages, the mutators and the reminder job agree.
- A term's `ends_on` is its last day (inclusive); `ended_on` on a term or office is the first day out. An office with no end of its own ends with its holder's term.
- Every date carries its evidence document. "Unevidenced" is derived from a missing document, never stored.
- Mutators refuse an office with two holders, an office outside its holder's term, or overlapping terms. Every such write, and every register change on pass, takes one register-wide advisory lock before reading, so concurrent changes are checked in turn. Problems the register already holds (board size, unreachable quorum, vacant MT or President, unevidenced dates) show as warnings instead, since the history has them.
- A trustee referenced by attendance, votes, signatures, declarations or a DSC enrolment can't be deleted; restricting foreign keys enforce it.

## Vault and registrations

- Every upload is checked for its real type, a duplicate by SHA-256 (unique, so simultaneous identical uploads are refused too), and its signatures, matched to trustees. An `.eml` is read for headers only, never its body.
- Registration certificates are also readable with finance access, matching the Registrations page. The R2 orphan cleanup keeps every key the vault references.
- Files never change once added; only their metadata can be corrected. A document can be deleted only while nothing points at it.

## Signing service

The signing service is the generic KeySeal pyHanko image with the pi-dash plugin (`services/signing-plugin`), internal with no public route, called with a bearer token. It reports certificate facts, pyHanko's verdicts and text-field values (a circular's answers), never document text.

- It trusts the system roots for timestamps only. Signers must chain to the CCA India roots bundled in the image. The image also bundles intermediates that complete chains a PDF leaves out (the eMudhra CAs behind Income Tax Department orders); they are never roots.
- An RSA signature whose DigestInfo omits the hash's NULL parameters, as the Income Tax Department's do, is accepted only in that one exact encoding.
- The validator uses pyHanko's default diff policy, except that a field's appearance may not be rewritten in place: otherwise pyHanko reads every later answers fill as a change to the locked field.
- Issuing circulars, making minutes and recording declarations need it ([the rule](governance-resolutions.md#signatures)). Without it, vault uploads are stored unchecked and can be checked later.

## Current board

As of circular PI/TR/2026-27/001 (ink-signed 18 October 2026):

| Trustee | Offices | Term |
|---|---|---|
| Sarjun H Hajathulla | Co-Founder; MT from 04-04-2026 | Life (4.4) |
| Somasundaram Ayyappan | Secretary from 07-12-2025; JMT from 18-10-2026 | 07-12-2025 to 06-12-2028 (co-option, 4.5) |

- Former: Chenthil Kumar S (Co-Founder, MT; resigned 04-04-2026 by DSC-signed letter), Sameedha Vinaykumar Salvi (Vice President; resigned 16-10-2026 by email), Swathipriya S (16-10-2025), Gagandeep Singh (13-10-2025), Anitha Samraj Chandrasekaran (17-11-2025; start unevidenced).
- President, Vice President and Treasurer are vacant: no casting vote until a President is elected.

The dev and E2E seeds share a fictional board of the same shape.

## Open questions

1. Version 2 values await counsel's final amendment wording.
