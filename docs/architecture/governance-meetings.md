# Governance: meetings

> **Load when**: board meeting, notice, agenda, attendance, quorum per agenda item, vote, casting vote, absentee written views, interest declared at a meeting, minutes, chair's signature, circulars to be noted.
> **Related**: `governance.md` (deed rules and versions), `governance-resolutions.md` (numbering, register changes, signature checks)

## Lifecycle

Draft, notice sent, open (from the start time), held, or cancelled. The rules live in `packages/shared/src/meetings.ts` and apply the deed version in force on the meeting's day, on client and server alike.

- **Notice** is refused short of the deed's days of notice. It fixes the attendance list to the board on the meeting's day and adds every passed circular no held meeting has noted (clause 4.18). The day, time and resolutions are then frozen; to change them, cancel and convene again.
- **Held** needs every resolution put to the vote and a chair recorded. A resolution with no decision is withdrawn on its item and copied to a new circular draft; cancelling hands resolutions back the same way.
- A resolution on an agenda is a `resolution` of kind `meeting`: the same templates and numbering as a circular, never issued as one.

## Votes and decisions

- **Present** means in person, or on video when the deed counts video.
- **Quorum** is per item: trustees present and not conflicted, against the deed's figure, with the MT among them. Arrivals, departures and a change of chair count only for items still to decide.
- **Votes that count** are those of trustees present plus written views of trustees away (clause 4.20). A trustee who declares an interest takes no part.
- **Result**: majority templates need a simple majority of counted votes; a tie goes to the chair's casting vote only when the deed gives one and the chair is present and not conflicted on the item, otherwise it fails. Two-thirds and removal thresholds count against the non-conflicted trustees on the attendance list, as on a circular.
- Deciding takes the meeting's row lock (which every attendance, vote, agenda and chair write takes first), then the resolution's row and the register lock, so the outcome matches the board it counted. The item stores what it was decided from (`decisionBasis`), and the page and minutes show that, not the current attendance. A pass takes the next number and makes its register change in the same transaction. An inquorate item records no decision and can be decided again.
- `absenceFlags` implements clause 4.23 (absent without leave from every meeting in six months and from three in a row) for a later cessation resolution.

## Minutes

- The minutes PDF is rendered from the record, with the chair's empty signature field. Editing the meeting's or an item's notes drops the generated copy (and withdraws an eSign copy's Leegality document), and a render is kept only if the meeting didn't change meanwhile, so the chair always signs the current record.
- The chair signs with the DSC helper (only the recorded chair, linked to that trustee, from the enrolled certificate), in Acrobat (the chair or a manager uploads it), or with Aadhaar eSign when chosen at making ([Aadhaar eSign](governance-resolutions.md#aadhaar-esign)). Every copy must be the generated PDF with exactly the chair's signature added.
- Signed minutes are accepted once, under the meeting's lock and against the copy checked: the vault document, the signed status and every passed resolution's evidence in one transaction. They get a long-term copy like a passed circular.

Meetings held before the app are vault documents (kind minutes). Not built: minutes written in the editor.
