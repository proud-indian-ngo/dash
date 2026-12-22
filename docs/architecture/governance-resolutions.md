# Governance: resolutions

> **Load when**: circular, circular resolution, resolution text, resolution template, issue, response, objection, conflict of interest on a circular, signature check, resolution number, register change on pass, withdraw, past resolution, DSC signing helper, `keyseal://`, certificate enrolment, Aadhaar eSign, Leegality, PAdES, long-term copies, re-timestamping.
> **Related**: `governance.md` (register, deed rules, vault, signing service)

## Lifecycle

| Step | Who | What happens |
|---|---|---|
| Draft | `governance.manage` | One resolution: the text and the template's register change |
| Issue | The office-holder the deed allows (version 1: the MT) | Up to ten drafts in order become one circular, signed with DSCs or Aadhaar eSign. Freezes revision 1 and renders one PDF. The register is read again on save; if the issuer's authority, the trustees in office or a threshold changed meanwhile, issue is refused |
| Respond | Each trustee it went to | Object to a resolution or declare a conflict on it (which leaves its count), then sign once: the signature assents to every open resolution not objected to |
| Pass / fail | | Assents reach the threshold; or objections put it out of reach, or the response date passes |
| Withdraw | The issuer | With a reason; decided resolutions stay |

Templates, the tally, who may issue on a date, numbering and the signature-page layout live in `packages/shared/src/resolutions.ts`. The PDF and the signature fields both read the layout so they line up.

### Deciding a resolution

Each resolution passes or fails on its own, settled in order under the circular's lock after every response. One whose register change only fits once an earlier one passes (a designation after an appointment) waits for it and fails if that one fails.

Passing takes the register lock, then the year's numbering lock, and makes the register change in the same transaction. A change the register can no longer take fails the resolution with the reason.

### Decision notices

Decision notices go through the `notify-resolution-decided` job so failed deliveries retry. The closing job enqueues its notice in the transaction that decides the circular, so a failed enqueue leaves it open for the next run.

### Paper and meeting resolutions

Past paper resolutions are recorded with their numbers so the series continues. While anything cites one, its number, kind and date are fixed. Paper signing after go-live is not supported; paper resolutions are only history.

Meeting resolutions share the numbering and register changes ([meetings](governance-meetings.md)).

## Text

Resolution text is rich text from the shared editor ([editor](editor.md)). It is limited to what the PDF prints faithfully, because trustees sign the PDF: no images, colours, code or cells merged down a column.

`resolutionBodySchema` (via `@pi-dash/shared/rich-text`) enforces the limits on every write and stores the canonical form. The editor, pages, PDF and plain-text conversion share one numbering rule for nested lists. The PDF side is `packages/pdf/src/rich-text.tsx` ([PDF](pdf.md#rich-text)).

## Signatures

Every signed document needs the signing service: without it nothing is issued and signed uploads are refused, because they can't be checked. So every signed copy has a form, and the validator has no case for one without.

### What a signature covers

Register numbers aren't printed: the signatures fix the bytes before the numbers exist.

The signing service adds every empty field in one incremental update, so each signature appends to the same file. Each signature field locks its trustee's answers field (FieldMDP).

Before a trustee signs, their answers are filled into their read-only answers field, so the signature covers what they assented and objected to. The fill is deterministic, so two requests for the same copy store the same bytes. Changing an answer after starting means starting again.

### Checks on a signed copy

A signed copy must be the copy given with exactly one more signature appended, intact, covering the whole file, in that trustee's own box and name. It may not be a certification (DocMDP) signature or lock any other trustee's fields, since either would break later signatures. Earlier signatures and answers fields must be unchanged, so a copy another trustee has moved past is refused as stale.

The validator also reviews everything appended to the copy given, because pyHanko judges only changes after a signature. Anything beyond signing a field is refused, including:

- any new widget (pyHanko counts even a new signature field as form filling)
- any change to how an existing widget renders other than the signed field

### Certificates

Certificates, at signing and enrolment, must chain to the bundled CCA India roots; a system root doesn't count. Every earlier signature must still pass, or the trustee is asked to tell the Managing Trustee. A certificate that fails now but has a trusted timestamp is checked again as of the timestamp, so one revoked after signing still counts.

### Revocation

Revocation is soft-fail, and fetching is off unless `SIGNING_ALLOW_FETCHING=true`. Fetches use only public destinations, checked on the socket address too, so DNS rebinding can't reach private addresses.

Indian CAs' OCSP servers (Verasys, eMudhra) drop connections from outside India, so from the German production host a fetch times out. Soft-fail doesn't cover a timeout, so the validator retries without fetching.

### Vault and storage

The passed PDF goes into the vault as evidence for the register entries it made. Terms and offices record the starting and ending resolutions separately, so filing either later fills the right date's evidence. Resolutions passing on the same PDF share one document, filed once by hash even under concurrent responses.

Signed copies are stored by content, so a stale copy never replaces an accepted one. The R2 orphan cleanup keeps every circular PDF, and an open circular's whole folder until it closes.

## Signing

A document is signed one way, chosen when it's made: DSC (the helper, or Acrobat as a fallback) or Aadhaar eSign only. The internal signing API authenticates the bearer token before reading a body; only `GET /health` is open.

### DSC

The DSC helper is KeySeal. Browsers can't reach PKCS#11 tokens, so the signature is made outside the browser and joined back on the server. `@keyseal/server` serves the job endpoint under `/api/signing` and the manifest at `/.well-known/keyseal.json`.

1. Enrolment, once per DSC (again on renewal): the helper proves it holds the key. The certificate must be in the trustee's name, valid, RSA, P-256 or P-384, chain to a CCA root and have non-repudiation, which refuses the token's encryption certificate.
2. Signing needs a recent sign-in. The page opens a `keyseal://` link with a one-time job token and polls the job. If no helper opens it within five seconds, it points to the Signing helper page.
3. The helper fetches the job; only the enrolled certificate is allowed. It asks for the PIN in its own window (never stored or sent), signs on the token and posts the signature back. Otherwise it posts why it gave up, which fails the job.
4. The service embeds the signature with a timestamp (PAdES B-T), then the copy goes through the [checks on a signed copy](#checks-on-a-signed-copy).

A job is completed one request at a time under a five-minute lease. A request that takes over a lapsed lease and finds the trustee's signature already recorded settles the job as signed.

Raising `MIN_HELPER_VERSION` in `signing-jobs.ts` forces trustees to update the helper before signing ([deployment](../../DEPLOYMENT.md)).

Acrobat is the fallback: download the copy with the answers filled in, sign the box in Acrobat or Reader, upload it.

### Aadhaar eSign

Aadhaar eSign is offered when Leegality is configured, for circulars, minutes, declarations and utilisation certificates. DSC copies, uploads and the helper refuse an eSign document. On a circular, answers are recorded in the dashboard, not the PDF.

#### Issuing a circular

The PDF has the boxes drawn and no fields, plus an empty form, because pyHanko can't review a signature that adds a document's first form.

It is sent to Leegality once with every trustee invited; Leegality sends no invitations itself. Each trustee needs a distinct email. Leegality can drop invitees, so a response that leaves one out is refused. The trustee's link is fetched when they open it, never stored.

Leegality's copy must show the same pages and catalog as ours and becomes the latest PDF. Invitations end with the response date, so it's at most 30 days away. Any failure deletes the Leegality document.

#### Recording eSigns

The dashboard takes eSigns on the signer's "I've signed", a manager's check, or the scheduled job ([jobs](jobs.md#schedules)).

Leegality's copy must extend the latest on record and only add signed fields. Each new signature passes the DSC checks, in an unsigned trustee's box and that trustee's name (the Aadhaar name counts).

The 30-minute certificate is checked as of the signature's timestamp, or for CDSL Ventures' untimestamped eSigns the reported signing time. Each counts as of when it was made, so one made by the response date counts even if taken later.

#### Answers and close

Once a trustee has eSigned, their objections and conflicts are refused. A trustee left with nothing to assent to has their invitation revoked.

When the circular is decided or withdrawn, the audit trail goes to the vault and the Leegality document is deleted, revoking other invitations. The job retries failures.

#### Other documents

Minutes, declarations and utilisation certificates (Head of the Organisation, then Chief Finance Officer, in order) are sent when made, for 30 days. Each signer needs a linked account. Making one again first withdraws the earlier Leegality document.

#### Checks in the plugin

Leegality's files need three things from the plugin:

- Leegality gives each new field the object number of the previous revision's cross-reference stream, which KeySeal reads as a change. The plugin frees only that number, and only when nothing refers to it.
- Protean eGov CA 2022, which the timestamps' chain needs, ships with the plugin.
- Only the plugin reads CDSL Ventures' explicit-tagged algorithm protection and BIT STRING names. The strict reader in pyHanko refuses these files, so their vault checks and long-term copies go through the plugin.

No revocation data is fetched for eSign certificates.

## Long-term copies

A passed circular's signed PDF gets a long-term copy at once: revocation data and a document timestamp (PAdES B-LTA). Downloads serve it. A [utilisation certificate](finance-grants.md#utilisation-certificates) gets one once both signers have signed.

A monthly job re-timestamps each copy a year after the last and retries failed ones.

## Open

- Not built: certifying (DocMDP) first signatures; the first signature is an approval signature.
- Not yet tried with real Acrobat files:
  - that they carry the answers field's lock into the signature
  - that they don't rewrite an existing field's appearance in place, which the validator reads as a change to earlier signatures
