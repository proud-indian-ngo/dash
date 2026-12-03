# Social API

> **Load when**: `/api/social/v1`, the social-artifacts pipeline, `social_api_token`, `requireSocialToken`, `social_post`, `social_run`, `event_partner`, post-event social fields, signed photo links, social digest, `social_paused`, `social_rules`, `social.manage`, the Social page.
> **Related**: `recurring-events.md`, `file-uploads.md`, `notifications.md`, `caching.md`

Machine-facing API for the social-artifacts generator (Instagram and LinkedIn posts). The contract is `social-artifacts/docs/strategy/dashboard-api-spec.md`; the consumer's typed client (`social-artifacts/worker/src/pipeline/dashboard.ts`) is the source of truth for response shapes. No browser consumer, so no CORS. Routes are in `apps/web/src/routes/api/social/v1/`, handlers in `apps/web/src/lib/social-api/`.

## Bearer tokens

- One token per consumer, scoped. Only the sha256 is stored, and the table is kept out of the schema barrel so it never reaches Zero. Lookup by hash means no constant-time compare is needed.
- The raw token is shown once. Create and revoke are audited without the token or its name.

## Endpoints

### Events

- Events come from the same expansion as the public feed, but `from` isn't clamped to now and cancelled rows stay.
- A virtual occurrence's id is `{seriesId}:{occDate}`; once materialised, it becomes the exception row id.
- "This and following" and "All upcoming events" cancels overwrite the RRULE's `UNTIL`, so the removed occurrences vanish from the feed. The pipeline treats a vanished occurrence as dropped.
- Attendance, photo count and notes stay null until the recap is marked ready.

### Photos and signed links

- The cap applies after ranking, so `do_not_use` photos come back flagged but never displace usable ones.
- Missing size or capture time is fetched once from Immich and stored; an unknown size is stored as `0` so it isn't fetched again.
- Media links are signed and expire (`apps/web/src/lib/social-media-url.ts`) so the media route needs no token; it streams from Immich.

### Stats

- Private sessions count towards every figure, but their partners are never published.

### Posted log

- `GET posted` returns `droppedAt` so the pipeline can delete a dashboard drop from Buffer. It acts only while `status` is `dropped`, since `droppedAt` survives a later `published`.
- The pipeline reads each post back from Buffer after its time and reports `published` or `failed`.

### Social digest

- It goes to the configured approver as a WhatsApp template; the pipeline never stores phone numbers. The idempotency key covers the India date and body, so the same digest sends once a day.

### Settings: pause switches and posting rules

The generator reads `GET settings` at the start of every run.

- A pause does not touch posts already in Buffer. Drop them on the Social page.
- `rules` are merged over the Worker's defaults, which the Worker owns; `SOCIAL_RULES_DEFAULTS` is only a display copy. The form stores only fields that differ.
- The schedule window `[buildTime, postTime)` must contain an HH:00 instant, because the Worker's cron runs hourly.
- Bad or missing rules give `rules: {}`, never a 500.

### Run reports

`POST runs` stores the pipeline's telemetry in `social_run`. It isn't audited, like a scheduled job.

## Social page and config

- `social.manage` holders may write only the social `app_config` keys; `settings.app_config` may write any. Clearing a field removes its key, so the API falls back to its default.
- Names come from a server function, never synced user rows: Zero has no column projection, so `socialPost.all` has no user relation.

### Dropping a post

Dropping marks a queued, approved or failed post `dropped`. The generator treats `dropped` as final, and any repeat `POST posted` except `published` keeps it dropped; `published` wins because the post went out anyway. The pipeline deletes the Buffer post on its next hourly tick, retrying for 3 hours after `dropped_at`; the dashboard holds no Buffer token.

## Event-side fields

### Social recap card

- Shown on ended, non-cancelled, non-Kalakriti sessions to people who can mark attendance, including a series parent as its first session (see [first session](recurring-events.md#first-session)). Materialising never copies the parent's recap; the events endpoint still lists a series' first date as a virtual occurrence, so a recap there counts in monthly stats but not on that listing.
- "No children at this event" saves `children_attended` as null, so a ready recap with a null count means no children and the API sends `attendance.children: null`. A typed 0 means children were expected but none came.

### Event form

- Partners are replaced as a set with fresh ids on each save, so a new exception or split series never reuses the source's ids.
- For "this" and exception edits, these fields are sent only when changed, so unchanged values keep inheriting.
- Event create, materialise and series update refuse a client row id that already exists, because Zero server inserts are `ON CONFLICT DO NOTHING` and a collision would be silent.

## Data

- `social_post.event_id` is the API id as sent and is never rewritten on materialisation, so it is not a foreign key.
