# Recurring events (RRULE)

> **Load when**: RRULE, recurrence, `seriesId`, `originalDate`, materialise, exdates, `excludeRules`, `expandSeries`, "this and following", `inheritVolunteers`, public events feed.
> **Related**: `data-layer.md`

## Model

RFC 5545 RRULEs on `teamEvent`. A series parent has `recurrenceRule` and no `seriesId`; an exception (materialised occurrence) has `seriesId` and `originalDate`; a standalone event has neither.

`expandSeries()` (`packages/shared/src/rrule-expand.ts`) turns a rule into virtual occurrences, which have no rows. An occurrence becomes an exception row only when someone edits or cancels it, adds a member or shows interest. Occurrence identity is an ISO date, so rules allow one time per date: sub-daily frequencies and compound recurrence sets are rejected. Expansion fails rather than return a partial series past its date cap.

Rules run in India time (a fixed +05:30), so weekdays, month days and `excludeRules` mean the day in India: a session at 00:30 on a Saturday in India is a Saturday, though it is Friday in UTC. The date key stays the occurrence's UTC calendar date, which `originalDate`, `exdates` and `seriesStartDate` use, and UNTIL keeps its UTC meaning. For a session from 05:30 to midnight in India the two dates agree.

Zero syncs only rows with `seriesId IS NULL`. Exceptions come through the parent's `exceptions` relation with each child's own visibility checked; a public parent never grants access to a private child.

### First session

The series' first session is the parent row itself, on `seriesStartDate` (its UTC start date), unless a saved row sits on that date (a start-date row, made by a `following` split or older code):

- No start-date row: joins, interest and sign-ups for that date land on the parent, `materialize` refuses the date, and the parent's page records attendance and the recap.
- A live start-date row is the first session. Joins for the date resolve to it, and the parent's page links to it instead of offering join, interest, attendance or the recap.
- A cancelled start-date row means the first session is cancelled, and joins for the date are refused.

## Team page display

`buildEventDisplayRows` renders every non-cancelled exception with no range filter, because series edits can orphan exceptions (see below) and this keeps them visible. A start-date row replaces the parent's first-session line so the date shows once. An exception row keeps `event` as the series parent, for recurrence and edit scopes, and the occurrence as `exception`; displayed details read `getRowDetails(row)`.

## Edit and cancel scope

"This event" (`this`), "This and following" (`following`) and "All events" (`all`), as in Google Calendar. `this` edits or cancels an exception, `following` truncates the series with UNTIL and starts a new one, and `all` updates the parent. The series row cancels only through `cancelSeries`; plain `cancel` refuses it.

- Truncation sets UNTIL to the second before the split date starts in UTC. UNTIL is inclusive, so this keeps a session at exactly midnight UTC on the split date off the old series.
- `following` on the series' own start date is every session, so it is treated as `all`, and the dialogs offer only "This event" and "All events" there.
- **Started sessions are never cancelled by a series scope.** `following` is refused when the session on the date, or an unsaved one after it, has started. Cancelling `all` before any session started cancels the series row and every exception; after, it cancels saved sessions that haven't started and truncates UNTIL after the last started one, so the series reads as ended, not cancelled, and keeps its attendance and recaps. If a session saved before the series' current first date has started (left by an `all` edit that moved the start), `all` refuses and asks for one session at a time. Because nothing started is cancelled, a lead without `events.cancel` may cancel `all`. Only `this` with `events.cancel` cancels a started session, with no notice and no poll closed.
- Every scope sends one notice to the members of the saved sessions it cancelled (and to the series' volunteers when it passes them on and unsaved sessions were dropped), and closes each cancelled row's RSVP poll.
- `restore` works only for a row that hasn't started ([event actions](teams-and-events.md#event-actions)). A session can't restore while its series row is cancelled. A series row restores with the sessions cancelled at the same moment, only while none has started. Unsaved sessions dropped by a cut stay dropped, since the old UNTIL is gone.
- An `all` edit also applies to a live start-date row, since it is the first session, but only for the fields the edit changes (`changedSeriesArgs`), because the dialog submits every field prefilled from the series.
- A `following` split inserts the new series with an empty roster and moves saved sessions on or after the date to it with their members, attendance, interest, recaps and cancellation, so no date is listed twice. The split day's row becomes the new series' start-date row, unless the new rule moves the first date, in which case it stays a distinct session.
- The WhatsApp group follows the continuing series, and only one series row may hold a group (`team_event_whatsappGroupId_uidx`), so the old row's group is cleared first. Before that, the old series' unsaved sessions before the split day that haven't ended are saved with the group in SQL, so their reminders, polls and joins keep it. A series whose first session is still upcoming at the split loses the group on that session, since the series row is that session.
- Orphaned exceptions: `all` can move the parent's start past existing exceptions, and a split that changes the time or weekday leaves moved sessions on dates the new rule no longer produces.
- A programme change applies forward only. Once a session has started or money is charged to the series (unless rejected or voided), `all` rejects it, so callers split with `following` or use `this`. A project change by finance applies in `all` scope at any time. Every path that writes an occurrence copies `programmeId`, `projectId` and `costCentreId` from the series.

### Edit form prefill

`buildScopedEditInitialValues` prefills "This event" from the occurrence and the two series scopes from the parent, since they save to the parent. "All events" keeps the parent's times, because `expandSeries` starts the series there. On the event page the parent loads separately, and the series scopes stay disabled until it arrives so an occurrence's values never save over the series.

## Materialisation

Occurrences are materialised by the `materialize` mutator, `resolveJoinTarget` (self-join and interest), a background job for past occurrences with members, the RSVP-poll job, and website sign-up (`packages/auth/src/register-interest-db.ts`). All honour `inheritVolunteers`. Self-join bypasses the `materialize` permission, and the unique index on (`seriesId`, `originalDate`) dedupes concurrent joins.

A session saved by a volunteer's join or interest takes the series' `createdBy`, never the volunteer's: `created_by` doesn't cascade, so a volunteer recorded there could not be deleted, and the creator gets the organiser's attendance reminders.

Interest is per session: it takes an optional occurrence date and lands on that session's row. Without a date, interest on a series that has started is rejected.

## Public feed

The website's events feed (`packages/shared/src/public-events.ts`) expands series server-side. Every exception row, cancelled ones included, replaces its virtual date; an exception without `publicArea` inherits the parent's. A cancelled or private parent hides all its occurrences, and Kalakriti-managed events are never listed.

Cities are cost centres ([finance and programmes](finance-and-programmes.md)). `?city=` takes an active cost centre code in any case; an unknown or inactive code is a 400 naming the active codes. `bangalore` and `bengaluru` are deprecated aliases of `BLR` until the website moves to codes. Each event's `city` is the code and `cityName` the centre's name; the area label appends the name unless the public area already names the city. `/api/public/openapi.json` is built per request from the active codes.
