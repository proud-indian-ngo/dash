# Gift a Smile wishlist

> **Load when**: Gift a Smile, Campaign, Wish, Item, Neighbourhood, wishlist import, `gift_a_smile.manage`, `/gift-a-smile`, `/api/gift-a-smile`.
> **Related**: `gift-a-smile-fundraisers.md` (Fundraisers), `authorization.md`, `audit-log.md`, `data-layer.md`, `finance-income.md`; terms in [CONTEXT.md](../../CONTEXT.md#gift-a-smile)

Donors on proudindian.ngo pay for a child's wished-for gift. The dashboard holds every record and runs the season; the website shows the public side. The product decisions are in the website repository's issue 51 (the map) and issue 65 (the build spec).

## What may leave the dashboard

The public sees a child's age, Neighbourhood, Item and price, and a Wish's public id. Name, centre, gender and class never leave, and no Wish has an address.

- Every Gift a Smile table is in the Postgres schema `private`, so nothing syncs through Zero ([data layer](data-layer.md#schema)). The screens read through server functions.
- A child's identity is its own table, `gift_wish_child`. Code that serves the public selects from `gift_wish` and never joins it.
- A Wish's public id is 8 random characters. Database ids and anything sequential stay inside.
- Fixtures, seeds, specs and screenshots use synthetic children. Never copy a row of the real sheet into the repository or an issue.

## Public API

`/api/gift-a-smile` is what proudindian.ngo is built against; its shapes are fixed in the build spec and typed in `packages/shared/src/gift-a-smile.ts`. Change a shape only together with the website.

- **No session.** The routes read no cookie and set none. CORS names one origin: `WEBSITE_ORIGIN` (the website by default), plus localhost outside production. Any other origin gets an answer without the header, so a browser there cannot read it.
- **Public fields are copied by name.** `buildGiftFeed` and `buildGiftStatus` build each response field by field from a query that selects only public columns of `gift_wish`. A new column stays private until someone adds it there.
- **The public status hides a draft.** While the public status is draft (the stored status, or an open Campaign before its opening time), the feed carries the Campaign and no Wishes, and the status carries no ids and zero counts. With no Campaign at all the status still answers, as a draft.
- **Withdrawn Wishes leave both reads.** A funded Wish stays in the feed, so its page on the website keeps working; the status says it is taken.
- **One cached copy.** Feed and status share one copy of the Wishes, held for ten seconds in the server and for ten in browsers and CDNs. A coordinator's edit or a Hold shows on the website within that time.
- **Rebuilds.** `sync-gift-a-smile-deploy` sends the website a `gift-a-smile-changed` dispatch when the feed changes ([jobs](jobs.md#schedules)). Hold and funded states are not in the feed, so payments never rebuild the site.

## Checkout

A donor's payment runs through `apps/web/src/lib/gift-a-smile/checkout.ts` and the Razorpay facts it depends on are in the build spec (section 6).

- **A Hold is one conditional update.** `POST baskets` moves every chosen Wish from Available to Held in one statement, inside the transaction that inserts the Basket. If fewer rows move than were asked for, the transaction rolls back, nothing is held, and the answer names the Wishes lost.
- **A lapsed Hold is takeable.** A Wish whose Basket's Hold has passed without a payment counts as Available to the next Basket, so no donor waits on the expiry job. `gift-a-smile-expire-holds` runs every minute for the status the website shows.
- **The order carries our reference only.** `receipt` and the single note `gift_basket` hold the Basket's order reference. Wishes, the donor and PAN never go to Razorpay.
- **A payment is applied once.** The webhook and `confirm` both call `settleGiftPayment`; the Basket's row lock and its payment id make the second a no-op. Razorpay does not promise an order between `payment.authorized`, `payment.captured` and `order.paid`, so all three are accepted.
- **Every paid order is checked Wish by Wish** (`settleBasketWishes`), because an order cannot be cancelled: a Wish still held for this Basket, or free again after its Hold lapsed, becomes Funded; a Wish someone else took is refunded. `gift-a-smile-refund` sends one refund for the taken Wishes under an idempotency key, so a retry cannot refund twice.
- **Each order asks for automatic capture** (`payment.capture` with its options), so capture does not depend on the account's setting. A payment that still arrives authorised only is captured first, for its full amount: Razorpay refunds nothing before capture and refuses a partial capture.
- **A second captured payment on a settled order funds nothing.** `settleGiftPayment` answers `second_payment` and puts it on the Needs attention list, to be kept or refunded; the money is still recorded as a donation by the import.
- **A Wish that goes back on the list takes its Item's price again** (`currentItemPrice`), because a price change passes Held Wishes by.
- **Release never frees a Basket that is being paid.** The website calls it when Checkout is dismissed or times out and when the page is hidden, which can happen mid-payment. So release first asks Razorpay for the order's payments and frees the Holds only when every attempt has failed or there is none; with an attempt created, authorised or captured, or when Razorpay cannot be asked, the Holds stay and the webhook or the Hold's end decides. It answers 204 either way.
- **A payment after a release is still checked.** A released or expired Basket keeps its order, so a late payment runs the same Wish-by-Wish check.
- **`clientKey` makes Pay repeatable.** The website sends one UUID per press of Pay. A repeat carries a fresh Turnstile token, which is verified like any other, and then gets the Basket and order the first request made, holding nothing more. That holds only while the Basket is open and the repeat asks for the same Wishes for the same donor: a Basket that is paid, refunded or expired answers `409 basket_not_open` with its id and status, and a known key with another body answers `409 client_key_reused`. Two requests racing on one key are settled by the key's unique index.
- **`GET baskets/:id` is how a page recovers** after a reload or a lost Checkout sheet: `open` while the Hold lasts, `expired` once it ended unpaid, otherwise the result `confirm` gives. The unguessable Basket id is the only credential and the answer names Wishes, nothing about the donor. Being a credential, it is kept out of the request log: the middleware logs `/baskets/:id`. It never answers `pending`: a payment shows once the webhook or `confirm` has recorded it.
- **The donation is the existing Razorpay path.** A Basket's payment is staged like any other; `giftBasketRaw` adds the donor's name, email and phone, and PAN and address when an 80G receipt was asked for, in the shape a Payment Page's notes have. The import then matches or creates the donor, records the contribution under the Campaign's earmark programme, and writes the collection event with the wishlist notice version the donor accepted. Refunds reach the contribution through `refund.processed`, as for any payment ([finance income](finance-income.md#refunds)).
- **Tax details stay only until the donation is recorded.** The Basket's PAN is encrypted like any donor identifier (`encryptSecret`, bound to the Basket's row), so `POST baskets` with a receipt answers 503 without `DATA_ENCRYPTION_KEY`. The import clears the Basket's PAN and address in the transaction that records the contribution, because the donor's record holds them from then. An unpaid Basket keeps them 24 hours after its Hold, since a donor can pay late and is owed the receipt, then they are cleared.
- **Turnstile** guards `POST baskets` with the action `gift-a-smile`, the one name the website mints every Gift a Smile token with. The website's hostname must be added to the Turnstile widget whose secret is `TURNSTILE_SECRET_KEY`.
- **Orders need the key secret.** Without `RAZORPAY_KEY_SECRET`, or with a test key in production, `POST baskets` answers 503 and holds nothing.
- **The confirmation is an email**, sent by `gift-a-smile-donor-message` once the payment is applied: the Wishes funded, or which were taken and refunded. Checkout requires an email address, so WhatsApp is not used. It tells the donor about their own payment, under the notice accepted at checkout ([collection records](finance-income.md#collection-records-dpdp)).

## Permissions

`gift_a_smile.manage` is the coordinator: the Campaign, the import, Wishes with children's names. Refunds and a donor's PAN and address are not part of it; they stay with the finance permissions ([authorization](authorization.md)). A refund needs both: the screens are the coordinator's, the action is finance's ([needs attention](#needs-attention-and-refunds)). So does recording a company's bank transfer and reading its PAN ([company blocks](#company-blocks)).

## Campaign

One Campaign runs at a time: the screens and the public feed read the newest one, and a new one can be created only once the last is handed over.

The stored status moves by a coordinator's action, never by the clock, because closing has consequences a person should start. The public status is derived from it (`publicCampaignStatus`): a wishlist opened ahead of its opening time shows as draft until then, and an open one stops taking payments at its closing time even before a coordinator closes it.

A wishlist can go back to draft only while every Wish is still Available.

## Items and prices

Children chose from a small set, so the Campaign lists its Items with an all-in price in whole rupees (the public feed gives rupees). A Wish copies the Item's name and price.

- Renaming an Item renames it on every Wish.
- A new price reaches only Wishes that are still Available. A Wish a donor is paying for or has paid keeps the price the donor saw.
- An Item with Wishes on the list can't be deleted.

## Import

The sheet is imported as CSV while the Campaign is a draft. After the wishlist opens there is no import; Wishes are added, corrected or withdrawn one at a time.

- The preview and the import run the same check (`reviewWishImport`), and the preview saves nothing.
- Blocking flags (the row is skipped): a missing field, an Item not on the Campaign's list, an age that is no number, a child already on the list or earlier in the file, a row the CSV reader could not read. An age outside 3 to 18 is flagged and still imports.
- The same child means the same full name at the same centre, ignoring case and spacing. Uploading a sheet twice therefore imports nothing the second time.
- The confirmed import re-checks the sheet inside its transaction and refuses when the count no longer matches the preview, so a coordinator never imports something other than what they saw.

## Wishes

States: Available, Held, Funded, Covered, Bought, Handed over. Withdrawn is a flag, not a state: the row stays, out of the feed and every count, and the child may be added again.

- Only an Available Wish can be withdrawn or change its Item.
- Corrections to a child's details are allowed until the Campaign is handed over.

## Messages and Cards

- **Nothing a donor wrote prints unapproved.** A Message waits as `pending` until a coordinator approves, edits or drops it; the queue lists only paid Baskets. A typed sign-off is the donor's words too, so a line with one is queued even without a Message, and the Card says "A friend" unless that line was approved or edited. `flagGiftMessage` reads the Message and the typed sign-off, marks phone numbers, emails, links and handles and sorts those first. It only orders the queue: an unflagged Message still needs a person.
- **A dropped Message becomes the standard greeting**, and the donor is not told. An edit is saved as the Card's words and approved in one step; the donor's own words stay on the Basket's row.
- **`giftCardFor` decides what a Card prints**, for the PDF and nothing else: approved words with the donor's chosen sign-off, otherwise the standard greeting. A Covered Wish's Card is signed "Proud Indian", so no child can tell whose gift had a donor.
- **Cards carry first names**, so `/api/gift-cards` needs a session with the permission, is never cached and is no part of the public API.

## Close, buying and handover

- **Close is a coordinator's action** and cannot be undone: every Available Wish becomes Covered. A Wish on Hold stays with its donor and is Covered if the Hold ends unpaid (`releaseHolds`), so no Wish is left Available after the close.
- **The buying list is Funded and Covered Wishes together**, by Item and Neighbourhood. A line is ticked Bought as a whole; one child can be unticked, and a substitute is a note on the Wish. The Wish keeps its Item and price: the donor paid for what they saw.
- **Handover is per Neighbourhood** and needs the wishlist closed and every gift there Bought. A gift for an absent child stays with the centre and counts as Handed over. When the last Neighbourhood is done the Campaign is Handed over.
- **Results are published by hand** after the handover: totals computed from the Wishes (`buildGiftResults`) and group photos a coordinator lists by link. Only then does the feed carry `results`. Photos are links to images hosted elsewhere; the dashboard stores no handover photo.
- **The delivery note goes once, on recorded consent.** The wishlist notice a donor accepts at checkout says they will get the confirmation and one note after the handover; that accepted, versioned notice is the consent. `GIFT_NOTICE_BEFORE_HANDOVER_NOTE` is the last version without that wording, so a Basket on it or on an earlier one gets no note (`handoverNoteDue`). The confirmation carries a signed link to `/api/gift-a-smile/handover-note`, where one button records the donor's no on the Basket; opening the link changes nothing, because mail scanners open links. `gift-a-smile-delivery-note` sends one email per Basket that is due it, after results are published, and checks again when it runs.

## Company blocks

A Block is a number of Wishes a company pays for by bank transfer. The public feed shows its Wishes as taken and names no company.

- **The written commitment holds the Wishes.** Assigning a Block takes that many Available Wishes, optionally from one Neighbourhood, and holds them with no expiry (`block_id` on the Wish, no Basket). It is all or nothing, and only while the wishlist is draft or open. The amount is fixed from those Wishes' prices then.
- **Finance records the transfer** (`finance.manage`): the bank reference, the date and optionally the company's PAN, which only finance reads back. The Wishes become Funded. The dashboard does not create the donation or the 80G receipt from this step: the transfer is matched and receipted under Income like any other bank credit ([bank statements](finance-bank-statements.md)), so there is one path for bank money.
- **An unpaid Block is Covered at close.** Its Wishes leave the Block and are paid from general funds, so a transfer recorded afterwards is refused and no child waits on a company.
- **The company greeting replaces a donor's Message** on its Cards, signed with the company's name, once a coordinator approves it. New words need approving again; without approved words the Cards carry the standard greeting, still signed by the company.
- **A company Fundraiser** is an ordinary Fundraiser a coordinator links to the Block by slug. Its page then carries the company's name and logo (an https link, hosted elsewhere) and counts the Block's Wishes once the transfer is recorded.
- **The export** (`/api/gift-block-export`) is a CSV for the company's CSR file: public id, age, Neighbourhood, Item and price per Wish. It carries no child's name.

## Needs attention and refunds

- **Four things reach the list** (`gift_attention`, one row per kind and payment): a paid payment that names a Basket the dashboard does not have, a payment whose amount differs from its Basket's, a second captured payment on a Basket that is already paid, and an automatic refund that failed. The refund job lists its failure and still throws, so pg-boss keeps retrying; a later success takes the item off again.
- **A coordinator has two ways out**, neither of which moves money: keep it as a general donation (the Razorpay import has already recorded the donation, so this only ends the wait), or, while the wishlist is open, assign Available Wishes worth exactly what was paid. Assigning needs a Basket, since without one there is no donor for a Card or a note.
- **Refunds need `finance.manage`**, which the admin role does not hold. Finance refunds a listed payment in full, retries a failed automatic refund, or refunds one Wish of a paid Basket from the Wishes list.
- **Razorpay first, then the Wish.** Every refund goes out under an idempotency key derived from the Basket and Wish, so a second press is the same refund. The automatic refund is one call whose amount (`refund_paise`) is set when the payment is settled and never changed: a Wish finance refunds later is its own refund and is not added to it, or a retry of a failed automatic refund would send that Wish's price twice. A whole payment refunded from the list is announced to the donor by email when it has a Basket. Afterwards the Wish leaves the donor: Available again while the wishlist is open and the gift is not bought, otherwise Covered, so a child's gift never depends on a refund. The contribution and its receipt follow through `refund.processed` ([finance income](finance-income.md#refunds)).
- **The daily comparison** (`gift-a-smile-reconcile`, also the "Check Razorpay now" button) reads three days of Razorpay payments and runs each Gift a Smile one through the same settle step the webhook uses. Settling is idempotent, so known payments pass and a missed webhook is made good.

## Audit

Writes are audited with ids and counts, and `gift_a_smile` is a record area (`RECORD_AUDIT_AREAS`) because its actions move donors' money, so its entries keep their actor. A child's name, a sheet's cells and its file name never enter the audit ledger ([audit ledger](audit-log.md#metadata)). The Wishes list and the import preview are reads and are not audited: the list is the coordinator's working view, gated by the permission.

## E2E

The checkout spec pays through a fake Razorpay (`packages/e2e/fake-razorpay.ts`, served by the fake GoWA process). `RAZORPAY_E2E_API_URL` points the checkout at it and stands in for the key secret; it is ignored in production. The other Razorpay specs still run without a key secret.

One Campaign at a time also holds in the test database. A Gift a Smile spec takes `lockGiftCampaign` for the whole file, clears the tables and builds the season it needs.
