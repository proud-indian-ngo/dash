# Teams and events

> **Load when**: teams, team leads, event members, team or event WhatsApp groups, `teamEvent` mutators, `/events`, attendance, event updates, photos, feedback, interest, `unoriented_volunteer`, home dashboard, Analytics, Scheduled messages, Settings > WhatsApp groups.
> **Related**: `recurring-events.md`, `authorization.md`, `notifications.md`, `jobs.md`, `file-uploads.md`, `auth.md`

The volunteer side of the dashboard. Start at `packages/zero/src/mutators/team-event.ts`. Event time rules, such as whether an event has started or its feedback deadline has passed, follow the server's clock ([data layer](data-layer.md#mutators)).

## Team leads

A team lead is a `teamMember` row with `role: "lead"`, unrelated to the custom `team_lead` role. Most team and event mutators call `assertHasPermissionOrTeamLead()` ([authorization](authorization.md)), so a lead can do on their own team's events what the global permission allows everywhere. The client mirrors it as `hasPermission("id") || isLead`.

## Teams

- A lead cannot remove or demote another lead; only `teams.manage_members` can.
- Those who manage members see each member's phone and email, because leads rarely hold `users.view` and touch devices cannot open the hover card. The same reasoning applies to event members and interest reviewers below.
- The add-member picker hides `unoriented_volunteer` users, but the mutator does not check it.
- Delete is blocked while any reimbursement, vendor payment or ledger entry is charged to one of the team's events, because those records must keep their event. Delete cascades the team's events.

### Team WhatsApp group

- Linking or switching a group adds the current members; the old group keeps its members. Add and remove jobs look up the team's current group when they run.
- `whatsappGroupId: null` unlinks without removing anyone; `undefined` leaves it unchanged.
- One owner per group: the server refuses a group already used by another team, event or app-wide group, because removing a member would remove them from the other owner's group. An event's own series shares its group. Links made before this rule keep working until changed (`whatsapp-group-link.ts`).

Invites instead of adds on the Cloud API, group JIDs and join links are in [notifications](notifications.md#group-invites).

## Events

An event (`teamEvent`) belongs to one team. Series, occurrences and edit scopes are in [recurring events](recurring-events.md).

Event detail loads action forms and secondary tab content on demand. Keep those imports lazy so viewing an event does not download editors or media viewers, or start queries for closed forms.

### Visibility

`restrictToAccessibleEvents()` (`packages/zero/src/queries/team-event.ts`) decides who sees an event. Expense queries expose the related event row separately, without an events permission, but never its members, interests, updates or photos; owning a request never grants access to a private event. `/events` has no route guard because every role except `external_user` holds `events.view_own`. The public website feed is separate ([public feed](recurring-events.md#public-feed)).

### Event actions

Each action takes its `events.*` permission or a lead of the event's team. Rules that are not obvious from the mutators:

- Only `events.cancel`, not a lead, can cancel an event or series session that has started (one that didn't happen), and that cancel sends no notice. "This and following" and "All upcoming events" never remove a started session ([recurring events](recurring-events.md#edit-and-cancel-scope)).
- Restore works only before the start: an event that started while cancelled didn't happen, so it stays cancelled. Restore sends no notice; reminders and the RSVP poll resume because they skip only cancelled rows. The cancel's notice and poll-closing jobs skip a cancel no longer in effect, so a quick undo sends nothing. A poll the cancel closed stays closed until Post poll replaces it ([polls](notifications.md#rsvp-polls)).
- Only `finance.manage` sees and sets an event's project ([Charged to](finance-and-programmes.md#expense-charged-to)).
- Kalakriti-managed events reject most mutators; the Edition manages their volunteers ([Kalakriti](kalakriti-registration.md)).

An event's WhatsApp group works as a team's, but syncs only the event's own `teamEventMember` rows, never the team's members. Changing a series' group with "All events" also moves saved occurrences still on the old group; occurrences given their own group keep it.

### Members and self-join

- Team members join and leave the event themselves, before the start only. Anyone else gets in through interest, an admin add, a "Yes" on the WhatsApp RSVP poll ([notifications](notifications.md)), or a signed sign-up link ([auth](auth.md#link-parameters)).
- Every add and remove path syncs the event's own WhatsApp group.
- Events of a team that works with children, and Kalakriti events, need the child-safeguarding policy acknowledged on every join path once a version is in force ([gate](governance-compliance.md#child-safeguarding-gate)).

### Attendance

Attendance is set per member row, only after the event starts. For a series, the first session's attendance lives on the parent row or its start-date row ([first session](recurring-events.md#first-session)); later sessions' live on their materialised occurrences. A past session not yet saved must be materialised by someone who can open it (`events.edit` or a lead) before attendance can be marked.

Marking an `unoriented_volunteer` present orients them ([orientation](auth.md#orientation)) and adds them to the event's team if needed. Marking absent or clearing attendance undoes neither, since the role or membership may have come from elsewhere.

### Interest

Volunteers who are not on the team ask to join a public event that has not started. Team members are rejected because they self-join. Approval adds the event member; requests still pending at the start expire.

The day before the start, each approved volunteer who is still `unoriented_volunteer` gets the event's details, its team leads' contacts and its instructions for new volunteers. The role is the signal because it marks someone not yet oriented, and orientation usually follows a first class. A session without instructions of its own sends its series', so instructions added to a series reach sessions already saved.

Website sign-ups file interest after email verification ([auth](auth.md#link-parameters)).

### Event updates

Rich-text posts in Plate JSON ([editor](editor.md)), open once the event starts. A lead or `event_updates.create` posts approved; another member posts `pending` for approval. Only leads and `event_updates.create` may add new images; others can keep images already in the content (`packages/zero/src/lib/event-update-content.ts`). Rejected updates can't be edited, and approved ones only with `event_updates.edit_all`.

### Event photos

Photos open when the event starts. A member's upload is `pending`; a lead's or `events.manage_photos` holder's is approved, and approval enqueues the Immich sync. `doNotUse` (skip in social posts) is also open to `events.manage_attendance`, because the toggle sits in the lead's social recap ([Social API](social-api.md)). Storage, sync and media access are in [file uploads](file-uploads.md#immich-event-photos).

### Anonymous feedback

- The window opens when the event ends and closes at the deadline, if any.
- `eventFeedback` holds the text and no user. `eventFeedbackSubmission` links user to response, is never synced to clients, and is checked on the server pass only. Creation locks both IDs until commit so a response can acquire only one owner under concurrent submissions. Members read their own response through a server function.
- `events.manage_feedback` and leads read responses; nobody sees who wrote what.
- Turning feedback on after the event has ended notifies members at once; earlier, the hourly feedback nudge covers it.

Event reminders, RSVP polls, nudges and digests are pg-boss schedules ([jobs](jobs.md#schedules)).

## Orientation

`unoriented_volunteer` is the default for new users ([auth](auth.md#orientation)). They can show interest and, once an event member, upload photos, post pending updates and give feedback. They cannot see teams, submit requests or vendors, or be picked as team members.

## WhatsApp groups

Settings > WhatsApp groups registers groups by JID for teams, events, scheduled messages and the app-wide orientation and all-volunteers groups.

`scan-whatsapp-groups` compares the two app-wide groups with users weekly. It deactivates active users who are in neither, after a 30-day grace from sign-up during which `group_join_reminder` is sent. Reminders need the Cloud API; with it off nobody is re-added, because repeated adds are a ban signal. It reactivates inactive, unbanned users found in a group. It aborts if the groups return no participants, so a GoWA outage can't deactivate everyone.

Group membership needs its own consent, because members see each other's numbers ([notice and consent](auth.md#age-notice-and-consent)). Every add path adds only people whose latest answer is yes; someone never asked, such as an account an admin or assistant made, is added once they agree. Legacy members stay in their groups until they answer. The scan never reminds or deactivates someone who said no, and the grace runs from the later of sign-up and their latest yes. `whatsapp-sync-user` removes a person from every group while banned or without a yes, and otherwise restores their default, team and live event groups. It runs on either consent answer and on any change to `banned`, including the admin plugin lifting an expired temporary ban at sign-in.

## Other pages

- **Home**: `external_user` is redirected to `/kalakriti`. The review panel keeps each permitted category visible at zero so its layout does not move as queries load.
- **Analytics**: spending is dated by when the money was spent (`spentAt`), which for a vendor payment moves as it is paid and invoiced, so it can differ from the books, which recognise vendor expenses on invoice acceptance. The home dashboard's spend totals use the same date. Outcomes rules are in [finance and programmes](finance-and-programmes.md#outcomes).
- **Scheduled messages**: each recipient is a `send-scheduled-whatsapp` job delayed to its time, so a message with pending recipients must be cancelled before deletion.
