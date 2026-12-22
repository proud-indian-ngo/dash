# Recurring events (RRULE)

> **Load when**: RRULE, recurrence, `seriesId`, `originalDate`, materialise, exdates, `excludeRules`, `expandSeries`, "this and following", `inheritVolunteers`, public events feed.
> **Related**: `data-layer.md`

## Model

Recurrence is RFC 5545 RRULEs on `teamEvent`. A row is one of three kinds:

- A series parent has `recurrenceRule` and no `seriesId`.
- An exception (a materialised occurrence) has `seriesId` and `originalDate`.
- A standalone event has neither.

### Occurrences

`expandSeries()` (`packages/shared/src/rrule-expand.ts`) turns a rule into virtual occurrences, which have no rows. An occurrence becomes an exception row only when someone edits or cancels it, adds a member or shows interest.

Occurrence identity is an ISO date, so rules allow one time per date: sub-daily frequencies and compound recurrence sets are rejected. Expansion fails rather than return a partial series past its date cap.

### India time and the date key

Rules run in India time (a fixed +05:30), so weekdays, month days and `excludeRules` mean the day in India. A session at 00:30 on a Saturday in India is a Saturday, though it is Friday in UTC.

The date key stays the occurrence's UTC calendar date, which `originalDate`, `exdates` and `seriesStartDate` use. UNTIL keeps its UTC meaning too. For a session from 05:30 to midnight in India the two dates agree.

### Zero sync

Zero syncs only rows with `seriesId IS NULL`. Exceptions come through the parent's `exceptions` relation with each child's own visibility checked. A public parent never grants access to a private child.

### First session

The series' first session is the parent row itself, on `seriesStartDate` (its UTC start date), unless a saved row sits on that date. Such a start-date row is made by a `following` split or older code, and its state decides the first session:

- No start-date row: joins, interest and sign-ups for that date land on the parent, `materialize` refuses the date, and the parent's page records attendance and the recap.
- A live start-date row is the first session. Joins for the date resolve to it, and the parent's page links to it instead of offering join, interest, attendance or the recap.
- A cancelled start-date row means the first session is cancelled, and joins for the date are refused.

## Team page display

`buildEventDisplayRows` renders every non-cancelled exception with no range filter. That keeps exceptions visible when series edits [orphan them](#orphaned-exceptions). A start-date row replaces the parent's first-session line so the date shows once.

An exception row keeps `event` as the series parent, for recurrence and edit scopes, and the occurrence as `exception`. Displayed details read `getRowDetails(row)`.

## Edit and cancel scope

An edit or a cancel takes one of three scopes, as in Google Calendar:

| Scope | Dialog label | What it does |
|---|---|---|
| `this` | "This event" | Edits or cancels an exception |
| `following` | "This and following" | Truncates the series with UNTIL and starts a new one |
| `all` | "All events" | Updates the parent |

The series row cancels only through `cancelSeries`; plain `cancel` refuses it.

### Split at a date

Truncation sets UNTIL to the second before the split date starts in UTC. UNTIL is inclusive, so this keeps a session at exactly midnight UTC on the split date off the old series.

A `following` split inserts the new series with an empty roster. It moves saved sessions on or after the date to the new series with their members, attendance, interest, recaps and cancellation, so no date is listed twice. The split day's row becomes the new series' start-date row. If the new rule moves the first date, that row stays a distinct session instead.

`following` on the series' own start date is every session, so it is treated as `all`. The dialogs offer only "This event" and "All events" there.

### WhatsApp group on a split

The WhatsApp group follows the continuing series. Only one series row may hold a group (`team_event_whatsappGroupId_uidx`), so the old row's group is cleared first.

Before that, the old series' unsaved sessions before the split day that haven't ended are saved with the group in SQL. Their reminders, polls and joins then keep it. A series whose first session is still upcoming at the split loses the group on that session, since the series row is that session.

### Cancel

A series scope never cancels a started session. What each scope does depends on what has started:

- `following` is refused when the session on the date, or an unsaved one after it, has started.
- `all` before any session started cancels the series row and every exception.
- `all` after a session started cancels saved sessions that haven't started and truncates UNTIL after the last started one. The series then reads as ended, not cancelled, and keeps its attendance and recaps.
- `all` refuses and asks for one session at a time if a session saved before the series' current first date has started. An `all` edit that moved the start leaves such a session.

Because nothing started is cancelled, a lead without `events.cancel` may cancel `all`. Only `this` with `events.cancel` cancels a started session, with no notice and no poll closed.

Every scope sends one notice to the members of the saved sessions it cancelled, and closes each cancelled row's RSVP poll. The notice also goes to the series' volunteers when the series passes them on and unsaved sessions were dropped.

### Restore

`restore` works only for a row that hasn't started ([event actions](teams-and-events.md#event-actions)). A session can't restore while its series row is cancelled. A series row restores with the sessions cancelled at the same moment, only while none has started. Unsaved sessions dropped by a cut stay dropped, since the old UNTIL is gone.

### Edits to all events

An `all` edit also applies to a live start-date row, since it is the first session. It applies only the fields the edit changes (`changedSeriesArgs`), because the dialog submits every field prefilled from the series.

### Orphaned exceptions

Series edits orphan exceptions in two ways:

- `all` can move the parent's start past existing exceptions.
- A split that changes the time or weekday leaves moved sessions on dates the new rule no longer produces.

### Programme and project changes

A programme change applies forward only. Once a session has started or money is charged to the series (unless rejected or voided), `all` rejects it, so callers split with `following` or use `this`. A project change by finance applies in `all` scope at any time.

Every path that writes an occurrence copies `programmeId`, `projectId` and `costCentreId` from the series.

### Edit form prefill

`buildScopedEditInitialValues` prefills "This event" from the occurrence and the two series scopes from the parent, since they save to the parent. "All events" keeps the parent's times, because `expandSeries` starts the series there.

On the event page the parent loads separately. The series scopes stay disabled until it arrives, so an occurrence's values never save over the series.

## Materialisation

Five paths materialise an occurrence, and all honour `inheritVolunteers`:

- the `materialize` mutator
- `resolveJoinTarget` (self-join and interest)
- a background job for past occurrences with members
- the RSVP-poll job
- website sign-up (`packages/auth/src/register-interest-db.ts`)

Self-join bypasses the `materialize` permission, and the unique index on (`seriesId`, `originalDate`) dedupes concurrent joins.

### Creator of a saved session

A session saved by a volunteer's join or interest takes the series' `createdBy`, never the volunteer's. `created_by` doesn't cascade, so a volunteer recorded there could not be deleted. The creator also gets the organiser's attendance reminders.

### Interest

Interest is per session: it takes an optional occurrence date and lands on that session's row. Without a date, interest on a series that has started is rejected.

## Public feed

The website's events feed (`packages/shared/src/public-events.ts`) expands series server-side. Every exception row, cancelled ones included, replaces its virtual date. An exception without `publicArea` inherits the parent's.

A cancelled or private parent hides all its occurrences, and Kalakriti-managed events are never listed.

### Cities

Cities are cost centres ([finance and programmes](finance-and-programmes.md)), and the feed uses their codes:

- `?city=` takes an active cost centre code in any case. An unknown or inactive code is a 400 naming the active codes.
- `bangalore` and `bengaluru` are deprecated aliases of `BLR` until the website moves to codes.
- Each event's `city` is the code and `cityName` the centre's name. The area label appends the name unless the public area already names the city.
- `/api/public/openapi.json` is built per request from the active codes.
