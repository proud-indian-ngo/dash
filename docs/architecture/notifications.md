# Notifications

> **Load when**: notification batching or digests, the Notification delivery page, `held_notification`, `notify-*` handlers, topic preferences, email templates, unsubscribe, bounces, WhatsApp Cloud API or templates, GoWA, polls, group invites.
> **Related**: `jobs.md` (enqueueing, queues, schedules), `observability.md`

Callers enqueue `notify-*` or `whatsapp-*` jobs ([jobs](jobs.md)); handlers send through `packages/notifications` (`sendMessage`, `sendBulkMessage`) and `packages/whatsapp`. Channels are the Zero-synced inbox, email through Resend, WhatsApp to people through Meta's Cloud API (or GoWA text until it is configured), and WhatsApp groups, polls and scheduled messages through GoWA.

Account deletion is the one synchronous send: capture the recipient's email delivery before deleting the user and send the confirmation only after the delete succeeds. It gets no inbox row, because inbox rows need a live user.

## Send flow

- Suppressed email addresses are left out at lookup, so those users get inbox and WhatsApp only. WhatsApp goes only to users whose phone is verified as on WhatsApp.
- An email retry resends the first attempt's recipient list from `private.email_batch_recipients`, because Resend rejects a reused idempotency key with a changed payload. Snapshots are replaced after 23 hours, inside Resend's 24-hour key window.

### Event reminder claims

Pre-event reminders and post-event nudges claim their event and interval before reading recipients. A failed read or delivery releases only that attempt's claim, so the cron retries while the event is still eligible. This is bounded retry protection, not durable delivery state: a crash can leave a stale claim, a retry outside the eligibility window is skipped, and an ambiguous GoWA result can deliver twice.

## Batching

Email and WhatsApp DMs are held for a short window and sent together, so a burst reaches each person as one message. The inbox is never held.

- Topics with `sendImmediately` in `TOPIC_CATALOG` aren't batched. Pass `immediate: true` for words that go stale within the window: reminders, time or place changes, cancellations, admin-composed messages.
- Batches are per recipient, topic and channel, so each digest has one exact unsubscribe link. Later messages don't extend the window.
- The flush re-reads read state, preferences, suppression and phones, so an unsubscribe inside the window is honoured.
- A claim's lease must stay longer than the flush job's expiry, so a later run takes over only after the first has stopped.
- A failed delivery is logged and stamped sent, except a thrown WhatsApp send, which expires the claim for a retry. Every row stamped sent without a send records why (give-up, kill switch, already read), for the delivery page.

### Idempotency keys

The inbox, held messages and the WhatsApp send log each dedupe by key for up to 90 days, so a key that repeats for a new event silently drops the second notification. A key that can recur (re-added to a team, a role changed back, a request reviewed again) must end in a row ID or a timestamp captured where the action happens and passed in the job payload, as `team-member-removed-…-${removedAt}` does. A retried job reuses the payload, so it still dedupes. Event leave notices key on `leftAt` for the same reason.

### Digests and event names

`buildDigest()` adds the topic to the subject, so digests of different topics don't thread together. Messages about one event name it with `eventLabel()` (name plus India-time date) unless the sentence gives the date, so same-named sessions read apart.

## Delivery page

`/notification-delivery` shows each person's copy of each notification over 90 days, the send logs' retention. It shows inbox and WhatsApp text, so it has its own permission rather than `jobs.manage`. The private tables aren't in Zero, so server functions page it, with statuses as SQL `CASE` columns so filters, paging and totals run in Postgres.

- "Off" and "No WhatsApp" read the recipient's current preference and phone, so they appear only where nothing was sent. Suppression is likewise current state.
- Group post receipts count distinct people; the group's size at send time isn't known. Full phone numbers never reach the browser.
- WhatsApp templates are edited in place under the same name, so the page renders the header, body and `params` stored at send time. Email content isn't kept.

## Topics and preferences

`TOPIC_CATALOG` (`packages/notifications/src/topics.ts`) owns each topic's channels, and editors, mutators and senders all enforce it. Preferences are read at send time; no row means all channels on. Required topics can't be turned off.

## Email

### Templates

`packages/email/src/templates/` uses inline hex tokens (`theme.ts`); keep them in step with `packages/design-system/styles.css`. Preview with `bun run dev:email` in `packages/email`.

`NotificationEmail` ends with a footer slot that only `buildNotificationEmail` fills in, plus a link to the dashboard's notification settings, so it is for dashboard users only: rendered and sent directly, the raw `%%PI_EMAIL_FOOTER_NOTE%%` placeholder reaches the reader. Gift a Smile's emails to donors and Fundraiser organisers use `GiftASmileEmail` (`renderGiftASmileEmail`) instead, in the wishlist's look; its header drawing is `apps/web/public/email/gift-a-smile.png`, served from the dashboard's own address because inboxes need an absolute URL and Gmail shows no SVG.

### Unsubscribe

Links are HMAC-signed under a key derived from `BETTER_AUTH_SECRET` and don't expire. `POST /api/email/unsubscribe` is the RFC 8058 one-click target; opening the `/unsubscribe` footer page changes nothing, so link scanners can't unsubscribe anyone. Both are authorised by the signature alone, so they sit outside the audit ledger.

### Email log

`private.email_message` holds one row per notification email per recipient, with no address, subject or content.

- A failed log write never fails or resends the email.
- Only email tagged `category: notification` is logged; auth, receipt and account-deleted email isn't. The webhook creates the row if an event beats the send's insert.
- Status moves forward only. Bounced, complained, failed and suppressed are terminal, though a complaint can follow delivery.

### Bounces and complaints

Resend posts events to `POST /api/email/webhook`, verified with `RESEND_WEBHOOK_SECRET`. A processing error returns 500 so Resend retries.

- Permanent bounces and spam complaints add the address to `private.email_suppression`. A hard bounce replaces a complaint, never the reverse.
- Verification and password-reset email skip hard bounces only, because someone who reported spam still asked for those.
- `users.edit` holders can resume email from the user sheet (audited).

## WhatsApp

### Cloud API

Messages to people use Meta's Cloud API once it is configured; otherwise everything goes through GoWA. A sender's `null` template is deliberate and, on the Cloud API, is not sent on WhatsApp at all; it doesn't fall back to GoWA. So admin-composed messages and GoWA-text reports reach WhatsApp only while the Cloud API is off.

#### Templates

Meta delivers business-initiated messages only as approved templates. The social digest template is in `social-api.md`.

- `packages/whatsapp/src/templates.ts` lists them, and its test enforces Meta's rules and our layout. The send log separates the stored header from the body with three new lines, so templates can't contain two blank lines in a row.
- `bun run whatsapp:templates submit` creates missing templates; `status` shows review state and category. Both need the production `APP_URL`, because a button's link is fixed at approval.
- `edit` replaces an existing template's components in place, keeping the name. Meta allows it only for APPROVED, REJECTED or PAUSED templates, never changes an approved one's category, and limits an approved one to one edit a day and 10 in 30 days. An edited template can't be sent until re-approved, so run `edit --dry-run`, then `edit --limit 1` as a canary and check `status` before the rest. The request must carry the current `category` and `parameter_format`, or Meta answers subcode 2388039, "status can't be changed".
- Messages sent between an edit and the deploy can show the other version in the send log. Use a new name only for a new template; Meta blocks a deleted name for about 30 days.
- Meta can move a template it reads as promotional to MARKETING, during review or after approval. Only the digest decision reads the live category. Ask for a review in WhatsApp Manager under Message templates, Template Category Updates.

#### Send log and errors

- The Cloud API has no idempotency key, so `sendWhatsAppNotification()` claims the message key in `private.whatsapp_message` before sending. A claim stuck in `sending` for 5 minutes is taken over by a retry, so a lost response can mean a second delivery.
- The row never stores the phone.
- Transient errors release the claim and throw so the job retries. Permanent errors mark the row `failed`.

#### Digests on the Cloud API

A batch is sent as the `notifications_summary` template while Meta holds it as UTILITY. If Meta moves it to MARKETING, messages go out individually unless there are more than 5, when the marketing summary is cheaper. If the template isn't approved, messages go out individually.

#### Webhook

`/api/whatsapp/cloud/webhook`, subscribed to the `messages` field. A processing error returns 500 so Meta retries. It ignores other `phone_number_id`s, because the business account may hold other numbers. Incoming messages get a fixed auto-reply once per sender per India day, inside Meta's 24-hour window; the reply's key is an HMAC of the sender's number, so the log reveals nothing.

#### Group invites

With the Cloud API on, adding someone to a group sends the `group_invite` template instead, unless GoWA already lists them, at most once per group per India day. Why: adding people who haven't saved the number is a strong ban signal for the GoWA number. Removals stay automatic.

- The button opens `/whatsapp-groups/$groupId/join`, which fetches the invite link from GoWA and redirects, because Meta doesn't allow chat.whatsapp.com links in buttons. It returns the link only to people entitled now, and never reveals the group name to others.
- The [weekly group scan](teams-and-events.md#whatsapp-groups) sends `group_join_reminder` with the same rules.
- Invites respect the WhatsApp preference for the Teams topic (team groups) or Events topic (event and app-wide groups), so someone who turned it off gets no invite or reminder and is still deactivated.

### GoWA gateway

`packages/whatsapp` wraps the GoWA REST API, pinned to one image version in both Compose files; the gowa-ui dashboard follows upstream ([deployment](../../DEPLOYMENT.md#whatsapp-gateway-optional)). GoWA doesn't guarantee atomic idempotency, so text delivery is at-least-once.

Scheduled WhatsApp jobs carry only message and recipient IDs and reload everything else, so queued content never authorizes delivery or signed attachment access. Sent and cancelled recipients and obsolete revisions are skipped, dead letters included.

### GoWA log

`private.gowa_message` holds one row per GoWA send for the [delivery page](#delivery-page), with the group JID or user, never a phone.

- A failed log write never fails or resends the message. Only a scheduled message that exhausts its retries is logged as failed.
- Receipts (`message.ack`) are stored without a user lookup or a check for the send's row, because a receipt can beat the send's insert; the page matches people by phone when it reads. Receipts no send claims within an hour (messages sent from the phone itself) are pruned.

### RSVP polls

Events with `postRsvpPoll` get a WhatsApp poll in their group before start. GoWA posts votes to `/api/whatsapp/webhook`, signed with `WHATSAPP_WEBHOOK_SECRET`.

- `resolved`, `partially_resolved` and `definition_missing` votes count because the app stores its own Yes/No hashes. Missing hashes and `decrypt_failed` are ignored; a decrypted empty array clears the RSVP.
- An event has one poll row. Posting again replaces a closed poll, with its votes, so a restored event can poll again; a poll closed because the event started is kept.
- Kalakriti-managed or Edition-linked events reject votes before any write, so webhooks can't bypass Edition enrolment.
- Locally, GoWA calls the Vite server at `host.docker.internal`.
