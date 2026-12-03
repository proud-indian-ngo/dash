# Kalakriti Registration

> **Load when**: any Kalakriti Edition work.
> **Related**: `CONTEXT.md` (glossary), `data-layer.md`, `authorization.md`, `notifications.md`, `e2e-testing.md`

## Boundary and model

Kalakriti lives under `/kalakriti/:year`. Logins are Better Auth `user` records, but every Kalakriti row belongs to one `kalakritiEdition`. A linked `teamEvent` exposes the Edition to shared event, reimbursement and vendor-payment workflows without owning Kalakriti state. Start at `packages/zero/src/mutators/kalakriti-*`.

Invariants:

- Sensitive joins repeat `editionId`, and composite foreign keys stop any row from crossing Editions.
- A Competition Division owns Entries and the Result. A Session only gives a Division a time and Venue.
- Edition and Center row locks serialise quotas, yearly-ID sequences, lifecycle changes, scans, results and stock.

### Lifecycle

```text
draft -> registration_open <-> registration_locked -> live -> archived
```

Opening registration needs registration readiness; going live needs [go-live readiness](#go-live). Only global administrators archive. `archived` is terminal, read-only and frees the single `live` slot; memberships, Guardian accounts and the linked event are left as they are. Existing-Entry music, transport, inventory and Guest and Judge rosters stay editable in any nonarchived state; scans, results and awards need `live`.

## Identity and access

`kalakriti.view` and `kalakriti.admin` are coarse gates. Operational authority comes from an active Edition Membership plus typed Responsibility Assignments, which never become global roles. `apps/web/src/lib/server/kalakriti-edition-access.ts` resolves access, and every command and Zero query checks Edition and assignment itself; hidden navigation is not authorisation. Unassigned membership grants nothing. Lead roles can have several holders. The rights below are spread across queries and mutators:

| Role | Scope | Capabilities |
| --- | --- | --- |
| Global / Edition administrator | All Editions / one Edition | Everything |
| Volunteer Coordinator | Edition | Volunteer roster and assignments; Liaison assignments; read people rosters; register blank cards; check in non-Students |
| Volunteer Management Volunteer | Edition | Same reads, blank cards and check-in; no assignment or login creation |
| Overall Events Lead | Edition | Categories and Venues; Judge management; attendance; results and finalisation |
| Category Lead | Categories | Read Categories and Venues; scoped Judges, attendance and results |
| Competition Coordinator / Volunteer | Competition | Scoped attendance; Coordinators also write results |
| Overall Liaison Lead | All Centers | Read Guardians, Students, Entries, transport and Food; Transport scans |
| Center Liaison Lead, Liaison Volunteer | Assigned Centers | As above, per Center |
| Guardian | Assigned Centers | Register Students and Entries; read own Centers' transport and Food |
| Transport Lead | Edition | Vehicles and Transport scans; no registration writes |
| Food Lead / Member | Edition | Meal scans and Food roster; Leads undo meals |
| Logistics Lead / Member | Edition | Inventory, Dispatch and Return |
| Hospitality Lead / Member | Edition | Read Guests and Judges; Leads manage Guests; check-in |
| Awards Lead / Member | Edition | Read all Competitions and Entries; award handovers |

### Volunteer roster and orientation

A local volunteer has a name and no login. A signed sign-up link for the linked event and approved public interest both produce an active, unassigned membership plus a `team_event_member` row. Removal archives the membership and drops the event member.

Orientation policy (`packages/db/src/kalakriti-orientation.ts`):

- Enrolling a central user, or assigning them any responsibility, promotes a persisted `unoriented_volunteer` to `volunteer`, in the enrolment transaction with session revocation. Caches, notifications and the orientation WhatsApp follow after commit, only if a row changed.
- Nothing else promotes (Edition creation, pending interest, local volunteers, Guardians), and removal never demotes.
- Enrolling or assigning a central user needs the child-safeguarding policy acknowledged once a version is in force ([gate](governance-compliance.md#child-safeguarding-gate)).

### Guardians and the linked event

- Guardians use the `external_user` role and a `kalakritiExternalIdentity` marker, and are excluded from central user lists and pickers.
- Archiving a Guardian's last active membership bans the account and revokes sessions. The same email can reactivate it in a later Edition.
- On `/events/$id`, the linked event's details are editable, but volunteers, cancel, recurrence and `isPublic` are driven by the Edition.

## Registration

- Each Center has separate Student and Entry controls. Closing a Center's registration requires every Student, including those with no Entries, to meet `minTotalCompetitions`.
- Student edits use the Student's real Center, never the directory's table filter.
- Student deletion and Entry removal are blocked once the Student has operations.
- Entry music: `kalakritiEntry.updateMusic` takes additions plus explicit removals, so a stale dialog cannot drop another editor's files. `musicUploadEnabled` blocks uploads only, not playback or removal. Audit metadata never holds filenames or object keys.

## Centers and transport

A Center's sheet (`?centerId=`) resolves against the authorised directory, so links cannot bypass scope. Restoring a Center leaves both registration controls closed. `kalakritiTransport.centers` never joins Students or Entries. Vehicle status is read-only, projected from [Center stage finalisation](#transport-scans-and-status).

## Guests and Judges

`kalakritiAttendee` holds Guests and Judges, with no login or membership. Guests are archived, which keeps history and blocks scans. Judges are deleted, refused once any check-in or meal exists. Judge yearly IDs are never reused. A Judge assignment links a Judge to whole Competitions and grants no scoring or attendance rights.

## Yearly IDs and QR codes

Students, Volunteers (`KALV`), Guardians (`KALG`), Guests and Judges get yearly IDs, immutable and never reused; a later Edition issues new ones.

### Detail-sheet JSON QR codes

Person QR codes encode `{"id":"<record-id>","type":"student|guardian|volunteer|guest|judge"}`. The `id` is the Student, Edition Membership or Attendee record ID, never the yearly ID or contact details.

- There is no credential table, and a QR proves nothing. Scanners check the stored kind matches `type`, then authorise operator and subject separately.
- Registering a blank printed card turns its UUID into the new record's ID; exact retries succeed. Scanning is lookup-only, so register a blank card before scanning it.
- A Volunteer card with an email creates and enrols a central user, which needs `users.create`. A Volunteer Management Volunteer can enrol only a user their own `user.create` audit entry names, with no other Edition membership, so the card flag cannot enrol existing users.

## Public schedule, exports and audit

- `/api/kalakriti/:year/schedule` is unauthenticated and allowlisted: no staff, contacts, Students or music.
- The registration export is an allowlisted, non-cacheable ZIP with spreadsheet formulas neutralised. There is no CSV import.
- Kalakriti audit entries are Edition-owned; reads apply Edition and responsibility scopes.

## Go-live and event-day operations

### Go-live

Go-live is offered only from `registration_locked`. It is blocked until registration configuration is complete, Center controls are closed, the Overall Events, Transport and Food Leads are assigned, and every active Center has a vehicle. The transition rechecks readiness and the single-live rule.

### Operation recording

`packages/zero/src/mutators/kalakriti-operation.ts` records on the server only. `kalakriti_operation` is append-only with a unique `operationId`: a retry by the original recorder is a no-op, and nobody else can reuse the key. The Scan modal's tabs (`apps/web/src/lib/kalakriti-event-day-policy.ts`) are a convenience; the server decides. Server lookups match `humanId` exactly, so the client normalises case before sending.

### Transport scans and status

The Center scan dialog waits for the Center's full roster and pins the current stage (`pickup`, `venue_arrival`, `venue_departure`, `drop_off`). Scans mark Students; finalising the stage advances the Center and every non-deleted vehicle.

- Pickup can finalise once one Student is marked; unmarked Students drop out of the trip. Later stages need every picked-up Student.
- Commands require the pinned `expectedStage`, so stale stages fail and finalisation cannot skip ahead.

### Competition attendance, Present and Attended

- In group Competitions, one scan also marks teammates who are present, each with its own operation.
- Attendance is append-only, with no undo.
- **Present** is effective `venue_arrival`. **Attended** is effective `competition_attendance` for the Division's actual Session, never another Session.

### Food roster and meal undo

- Guests, Judges, Guardians and Volunteers reach Food readers through server projections (`functions/kalakriti-food.ts`) because Zero would sync their contact snapshots. Keep the scoped Food membership query out of the synced query registry. Students stay live through Zero.
- Counts and rows wait for a complete authorised snapshot, and later sync gaps keep the last complete one.
- Undo appends a `meal_correction` and never deletes. The meal can then be served again by a fresh scan, not by continuous camera frames.

## Inventory

- Returns do not reconcile against dispatches. Adjustments need a reason and fail if the balance changed since it was shown.
- Dispatch and Return scan a Volunteer; the optional Competition or role must be one of their assignments and is stored as a snapshot.
- Volunteer names come from a server projection (`functions/kalakriti-inventory.ts`) because Zero would sync membership contacts.
- `recordBatch` preflights every line under the Edition lock, so a failure writes nothing. Items can be archived only at zero stock.

## Competitions and scheduling

`createCompetition` and `updateCompetition` save rules, Divisions and Sessions in one transaction, checking Venue and Student overlap. After registration locks, names, Session times and Venues can still change, but eligibility and Divisions cannot. During Live, a Competition or Session can be cancelled or restored only after withdrawing its published results and reopening finalisation.

## Results and finalisation

`packages/zero/src/mutators/kalakriti-result.ts` runs server-only, with one current result per Division.

- A published result names a winner and runner-up, each with an attended member, and carries scorecards.
- Commands take the Edition lock and compare versions. Corrections keep old revisions.
- The first publication freezes point values. Points count once per Entry.
- Center standings go to everyone with Edition access; result detail and scorecards stay with result staff.
- Finalisation needs every active Division scheduled with both awards and at least two Centers ranked. Ties at first or second need an order and reason. Reopening keeps history.

## Awards handovers

- `kalakriti_award_handover` stores status and version; no row means pending. `kalakriti_award_command` stops retries replaying an old action after an undo.
- Awards roles can award and undo while Live, even after finalisation.
- Result changes are refused while an affected prize is marked awarded; undo the handover first.

## Dashboards

- `lib/server/kalakriti-dashboard-summary.ts` returns only authorised aggregates. Failures show stale data, denied reads clear it, and loading never shows zero.
- Work-page summary cards count over the full authorised set, not the filtered slice. Transport stage counts are never summed.

## Testing

Specs are in `packages/e2e/tests/kalakriti/`. The dashboard database test needs `KALAKRITI_DASHBOARD_DB_TEST=1`. Lanes and the release gate are in `e2e-testing.md`.
