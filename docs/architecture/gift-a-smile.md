# Gift a Smile wishlist

> **Load when**: Gift a Smile, Campaign, Wish, Item, Neighbourhood, wishlist import, `gift_a_smile.manage`, `/gift-a-smile`, `/api/gift-a-smile`.
> **Related**: `gift-a-smile-fundraisers.md` (Fundraisers, company Blocks), `authorization.md`, `audit-log.md`, `data-layer.md`, `finance-income.md`; terms in [CONTEXT.md](../../CONTEXT.md#gift-a-smile)

Donors on proudindian.ngo pay for a child's wished-for gift. The dashboard holds every record and runs the season. The product decisions are in the website repository's issue 51 (the map) and issue 65 (the build spec).

## What may leave the dashboard

The public sees a child's age, Neighbourhood, Item and price, and a Wish's public id. Name, centre, gender and class never leave, and no Wish has an address.

- Every Gift a Smile table is in the Postgres schema `private`, so nothing syncs through Zero ([data layer](data-layer.md#schema)). The screens read through server functions.
- A child's identity is its own table, `gift_wish_child`. Code that serves the public selects from `gift_wish` and never joins it.
- A Wish's public id is 8 random characters. Database ids and anything sequential stay inside.
- Fixtures, seeds, specs and screenshots use synthetic children. Never copy a row of the real sheet into the repository or an issue.

## Public API

`/api/gift-a-smile` is what proudindian.ngo is built against. Its shapes are fixed in the build spec and typed in `packages/shared/src/gift-a-smile.ts`. Change a shape only together with the website.

### No session

The routes read no cookie and set none. CORS names one origin: `WEBSITE_ORIGIN` (the website by default), plus localhost outside production. Any other origin gets an answer without the header, so a browser there cannot read it.

### Fields copied by name

`buildGiftFeed` and `buildGiftStatus` build each response field by field from a query that selects only public columns of `gift_wish`. A new column stays private until someone adds it there.

### Drafts and withdrawals

While the public status is draft, the feed carries the Campaign and no Wishes, and the status carries no ids and zero counts. That covers a stored draft, or an open Campaign before its opening time. With no Campaign at all the status still answers, as a draft.

Withdrawn Wishes leave both reads. A funded Wish stays in the feed, so its page on the website keeps working; the status says it is taken.

### Cache and rebuilds

Feed and status share one cached copy of the Wishes, held ten seconds in the server and ten in browsers and CDNs. So an edit or a Hold shows on the website within that time.

`sync-gift-a-smile-deploy` sends the website a `gift-a-smile-changed` dispatch when the feed changes ([jobs](jobs.md#schedules)). Hold and funded states are not in the feed, so payments never rebuild the site.

## Checkout

A donor's payment runs through `apps/web/src/lib/gift-a-smile/checkout.ts`. The Razorpay facts it depends on are in the build spec (section 6).

### Holds

A Hold is one conditional update. `POST baskets` moves every chosen Wish from Available to Held in one statement, inside the transaction that inserts the Basket. If fewer rows move than were asked for, the transaction rolls back, nothing is held, and the answer names the Wishes lost.

A Wish whose Basket's Hold has passed without a payment counts as Available to the next Basket, so no donor waits on the expiry job. `gift-a-smile-expire-holds` runs every minute for the status the website shows.

A Wish that goes back on the list takes its Item's price again (`currentItemPrice`), because a price change passes Held Wishes by.

### Razorpay order

- **Our reference only.** `receipt` and the single note `gift_basket` hold the Basket's order reference. No Wish, donor or PAN goes to Razorpay.
- **Automatic capture.** Each order asks for it (`payment.capture` with its options), so capture does not depend on the account's setting. A payment that still arrives authorised only is captured first, for its full amount. Razorpay refunds nothing before capture and refuses a partial capture.
- **Key secret.** Without `RAZORPAY_KEY_SECRET`, or with a test key in production, `POST baskets` answers 503 and holds nothing.
- **Turnstile** guards `POST baskets` with the action `gift-a-smile`. The website's hostname must be on the widget whose secret is `TURNSTILE_SECRET_KEY`.

### Settlement

A payment is applied once. The webhook and `confirm` both call `settleGiftPayment`; the Basket's row lock and its payment id make the second a no-op. Razorpay does not promise an order between `payment.authorized`, `payment.captured` and `order.paid`, so all three are accepted.

Every paid order is checked Wish by Wish (`settleBasketWishes`), because an order cannot be cancelled:

- A Wish still held for this Basket, or free again after its Hold lapsed, becomes Funded.
- A Wish someone else took is refunded.

`gift-a-smile-refund` sends one refund for the taken Wishes under an idempotency key, so a retry cannot refund twice.

A second captured payment on a settled order funds nothing. `settleGiftPayment` answers `second_payment` and puts it on the Needs attention list, to be kept or refunded. The money is still recorded as a donation by the import.

### Release

Release never frees a Basket that is being paid. The website calls it when Checkout is dismissed or times out and when the page is hidden, which can happen mid-payment. So release first asks Razorpay for the order's payments:

- It frees the Holds only when every attempt has failed or there is none.
- With an attempt created, authorised or captured, or when Razorpay cannot be asked, the Holds stay and the webhook or the Hold's end decides.

It answers 204 either way. A late payment is still checked: a released or expired Basket keeps its order.

### Repeating Pay

`clientKey` makes Pay repeatable. The website sends one UUID per press of Pay. A repeat carries a fresh Turnstile token, which is verified like any other. It then gets the Basket and order the first request made, holding nothing more.

That holds only while the Basket is open and the repeat asks for the same Wishes for the same donor:

- A Basket that is paid, refunded or expired answers `409 basket_not_open` with its id and status.
- A known key with another body answers `409 client_key_reused`.

Two requests racing on one key are settled by the key's unique index.

### Page recovery

`GET baskets/:id` is how a page recovers after a reload or a lost Checkout sheet. It answers `open` while the Hold lasts, `expired` once it ended unpaid, otherwise the result `confirm` gives. It never answers `pending`: a payment shows once the webhook or `confirm` has recorded it.

The unguessable Basket id is the only credential and the answer names Wishes, nothing about the donor. The request log records it as `/baskets/:id`.

### Donation

The donation is the existing Razorpay path. A Basket's payment is staged like any other. `giftBasketRaw` adds the donor's name, email, phone, address, `gift.wants_80g` and the PAN for 80G, in the shape a Payment Page's notes have.

The import then matches or creates the donor and records the contribution under the Campaign's earmark programme. It writes the collection event with the wishlist notice version the donor accepted. Refunds reach the contribution through `refund.processed`, as for any payment ([finance income](finance-income.md#refunds)).

### Receipt

The dashboard issues the receipt, since Razorpay sends none for a dashboard order. The contribution is marked `dashboard_order` and receipted like a direct gift: issued on import, emailed after the cooling-off hour ([receipts](finance-receipts-and-returns.md#delivery)).

- A receipt needs name and address with PIN, and the 80G line a valid PAN.
- The API requires every donor's address (without one the gift counts as anonymous for tax) and takes a PAN only for 80G.
- A gift without 80G is imported with `deduction_eligible` no, so it is receipted without the line.
- A refund recorded before the receipt is issued blocks it; one after stays a flag for finance.

### Personal details

The import clears the Basket's PAN and address in the transaction that records the contribution, because the donor's record holds them from then. An unpaid Basket keeps its address and PAN 24 hours after its Hold, since a donor can pay late and is owed the receipt. Then they are cleared.

The Basket's PAN is encrypted like any donor identifier (`encryptSecret`, bound to the Basket's row), so `POST baskets` with a receipt answers 503 without `DATA_ENCRYPTION_KEY`.

Personal details go 90 days after the last handover day ([retention](auth.md#retention)), whatever the Wishes' state: enter a postponed handover's date. Jobs then answer `contact_deleted`; Wishes show "Name deleted".

### Donor messages

The confirmation is an email, sent by `gift-a-smile-donor-message` once the payment is applied: the Wishes funded, or which were taken and refunded. It tells the donor about their own payment, under the notice accepted at checkout ([collection records](finance-income.md#collection-records-dpdp)).

WhatsApp goes only on the donor's tick. `whatsappOptIn` on `POST baskets` is stored on the Basket and honoured only on a notice from `GIFT_NOTICE_WITH_WHATSAPP` on, which says so. An older notice keeps its email-only meaning.

Then the confirmation (when anything was funded) and the handover note also go as the `gift_a_smile_payment` and `gift_a_smile_handover` templates, after the email. They go only through the Cloud API with the template approved; otherwise nothing is sent and the job's output says why. Never GoWA: a gateway number texting strangers risks a ban. The handover note's opt-out covers both copies.

## Permissions

- `gift_a_smile.manage` is the coordinator: the Campaign, the import, Wishes with children's names. Refunds and a donor's PAN and address are not part of it ([authorization](authorization.md)).
- `gift_a_smile.refund` is also needed for a refund. The admin and finance admin roles hold it and a coordinator's role does not (owner decision). The screens are the coordinator's, the action is theirs ([needs attention](#needs-attention-and-refunds)).
- `finance.manage`: recording a company's bank transfer and reading its PAN ([company blocks](gift-a-smile-fundraisers.md#company-blocks)).

## Campaign

One Campaign runs at a time. The screens and the public feed read the newest one, and a new one can be created only once the last is handed over.

The stored status moves by a coordinator's action, never by the clock, because closing has consequences a person should start. The public status is derived from it (`publicCampaignStatus`):

- A wishlist opened ahead of its opening time shows as draft until then.
- An open one stops taking payments at its closing time even before a coordinator closes it.

A wishlist can go back to draft only while every Wish is still Available.

## Items and prices

The Campaign lists its Items with an all-in price in whole rupees. A Wish copies the Item's name and price.

- Renaming an Item renames it on every Wish.
- A new price reaches only Available Wishes; a Held or Funded Wish keeps the price its donor saw.
- An Item in use can't be deleted.

## Import

The sheet is imported as CSV while the Campaign is a draft; once it opens, Wishes change one at a time.

The preview and the import run the same check (`reviewWishImport`), and the preview saves nothing. The confirmed import re-checks the sheet in its transaction and refuses if the count differs from the preview.

Class and First name may be blank. A blocking flag skips the row:

- a missing field
- an Item not on the Campaign's list
- an age that is no number
- a repeat of a Wish on the list or earlier in the file
- an unreadable row

An age outside 3 to 18, or a namesake, is flagged and still imports.

A repeat matches name and centre (ignoring case and spacing), class, gender, age and Item, so a sheet uploaded twice imports nothing new. Matching only name and centre is a namesake. The Add Wish form refuses a repeat unless ticked as a different child, such as a twin.

## Wishes

States: Available, Held, Funded, Covered, Bought, Handed over. Withdrawn is a flag, not a state: the row stays, out of the feed and every count, and the child may be added again.

- Only an Available Wish can be withdrawn or change its Item.
- Corrections to a child's details are allowed until the Campaign is handed over.

## Messages and Cards

### Messages

Nothing a donor wrote prints unapproved. A Message waits as `pending` until a coordinator approves, edits or drops it; the queue lists only paid Baskets.

A typed sign-off is the donor's words too, so a line with one is queued even without a Message. The Card says "A friend" unless that line was approved or edited.

`flagGiftMessage` reads the Message and the typed sign-off, marks phone numbers, emails, links and handles and sorts those first. It only orders the queue: an unflagged Message still needs a person.

A dropped Message becomes the standard greeting, and the donor is not told. An edit is saved as the Card's words and approved in one step; the donor's own words stay on the Basket's row.

### Cards

`giftCardFor` decides what a Card prints, for the PDF and nothing else: approved words with the donor's chosen sign-off, otherwise the standard greeting. A Covered Wish's Card is signed "Proud Indian", so no child can tell whose gift had a donor.

Cards carry first names, so `/api/gift-cards` needs a session with the permission, is never cached and is no part of the public API.

## Close, buying and handover

### Close

Close is a coordinator's action and cannot be undone: every Available Wish becomes Covered. A Wish on Hold stays with its donor and is Covered if the Hold ends unpaid (`releaseHolds`), so no Wish is left Available after the close.

### Buying list

The buying list is Funded and Covered Wishes together, by Item and Neighbourhood. A line is ticked Bought as a whole; one child can be unticked, and a substitute is a note on the Wish. The Wish keeps its Item and price: the donor paid for what they saw.

### Handover

Handover is per Neighbourhood and needs the wishlist closed and every gift there Bought. A gift for an absent child stays with the centre and counts as Handed over. When the last Neighbourhood is done the Campaign is Handed over.

Results are published by hand after the handover: totals computed from the Wishes (`buildGiftResults`) and the approved photos. Only then does the feed carry `results`.

### Delivery note

The note goes once, on recorded consent. The wishlist notice a donor accepts at checkout says they will get the confirmation and one note after the handover. That accepted, versioned notice is the consent.

`GIFT_NOTICE_BEFORE_HANDOVER_NOTE` is the last version without that wording, so a Basket on it or on an earlier one gets no note (`handoverNoteDue`).

The confirmation carries a signed link to `/api/gift-a-smile/handover-note`, where one button records the donor's no on the Basket. Opening the link changes nothing, because mail scanners open links.

`gift-a-smile-delivery-note` sends one note per Basket that is due it, after results are published, and checks again when it runs.

## Photos and logos

Both are served from the dashboard's origin, which the website's CSP allows, so the bytes pass through, not a redirect to R2. Uploads use the `gift-a-smile` surface ([file uploads](file-uploads.md)).

A photo is public once approved and the results are out; until then the public gets 404 and coordinators see it to check it. Approving confirms a group photo whose description names no child. The upload refuses a description holding a first name from the season's list, a guard against slips only.

Public images are cached five minutes, so a deleted photo leaves the website soon. A logo is public while its Block stands; its address carries a version, so a new upload is not served stale.

## Needs attention and refunds

### The list

Four things reach the list (`gift_attention`, one row per kind and payment):

- a paid payment that names a Basket the dashboard does not have
- a payment whose amount differs from its Basket's
- a second captured payment on a Basket that is already paid
- an automatic refund that failed

The refund job lists its failure and still throws, so pg-boss keeps retrying; a later success takes the item off again.

### Ways out

A coordinator has two ways out, neither of which moves money:

- Keep it as a general donation. The Razorpay import has already recorded the donation, so this only ends the wait.
- While the wishlist is open, assign Available Wishes worth exactly what was paid. Assigning needs a Basket, since without one there is no donor for a Card or a note.

### Refunds

Refunds need `gift_a_smile.refund` ([permissions](#permissions)). They refund a listed payment in full, retry a failed automatic refund, or refund one Wish of a paid Basket from the Wishes list.

Razorpay first, then the Wish. Every refund goes out under an idempotency key derived from the Basket and Wish, so a second press is the same refund. A whole payment refunded from the list is announced to the donor by email when it has a Basket.

The automatic refund is one call whose amount (`refund_paise`) is set when the payment is settled and never changed. A Wish finance refunds later is its own refund and is not added to it. Otherwise a retry of a failed automatic refund would send that Wish's price twice.

Afterwards the Wish leaves the donor: Available again while the wishlist is open and the gift is not bought, otherwise Covered. So a child's gift never depends on a refund. The contribution and its receipt follow through `refund.processed` ([finance income](finance-income.md#refunds)).

### Daily comparison

`gift-a-smile-reconcile`, also the "Check Razorpay now" button, reads three days of Razorpay payments. It runs each Gift a Smile one through the same settle step the webhook uses. Settling is idempotent, so known payments pass and a missed webhook is made good.

## Audit

Writes are audited with ids and counts. `gift_a_smile` is a record area (`RECORD_AUDIT_AREAS`) because its actions move donors' money, so its entries keep their actor.

A child's name, a sheet's cells and its file name never enter the audit ledger ([audit ledger](audit-log.md#metadata)). The Wishes list and the import preview are reads and are not audited: the list is the coordinator's working view, gated by the permission.

## E2E

The checkout spec pays through a fake Razorpay (`packages/e2e/fake-razorpay.ts`, served by the fake GoWA process). `RAZORPAY_E2E_API_URL` points the checkout at it and stands in for the key secret; it is ignored in production. The other Razorpay specs still run without a key secret.

One Campaign at a time also holds in the test database. A Gift a Smile spec takes `lockGiftCampaign` for the whole file, clears the tables and builds the season it needs.
