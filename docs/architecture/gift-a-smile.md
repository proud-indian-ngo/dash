# Gift a Smile wishlist

> **Load when**: Gift a Smile, Campaign, Wish, Item, Neighbourhood, wishlist import, `gift_a_smile.manage`, `/gift-a-smile`, `/api/gift-a-smile`.
> **Related**: `authorization.md`, `audit-log.md`, `data-layer.md`, `finance-income.md`; terms in [CONTEXT.md](../../CONTEXT.md#gift-a-smile)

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

## Permissions

`gift_a_smile.manage` is the coordinator: the Campaign, the import, Wishes with children's names. Refunds and a donor's PAN and address are not part of it; they stay with the finance permissions ([authorization](authorization.md)).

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

## Audit

Writes are audited with ids and counts. A child's name, a sheet's cells and its file name never enter the audit ledger ([audit ledger](audit-log.md#metadata)). The Wishes list and the import preview are reads and are not audited: the list is the coordinator's working view, gated by the permission.

## E2E

One Campaign at a time also holds in the test database. A Gift a Smile spec takes `lockGiftCampaign` for the whole file, clears the tables and builds the season it needs.
