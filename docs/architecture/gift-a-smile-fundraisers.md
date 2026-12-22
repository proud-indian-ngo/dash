# Gift a Smile fundraisers

> **Load when**: Fundraiser, organiser, management link, `/api/gift-a-smile/fundraisers`, `/gift-a-smile/fundraisers`, Block, company, `/gift-a-smile/companies`.
> **Related**: [gift-a-smile.md](gift-a-smile.md) holds the rules for Wishes, checkout and refunds; terms in [CONTEXT.md](../../CONTEXT.md#gift-a-smile)

## Fundraisers

A Fundraiser is a donor-made page that counts Wishes. It holds no money and reserves no Wishes. A Basket names it by slug, and its progress is counted from Baskets whose Wishes are still funded, so a refund lowers it.

### Approval

Two gates stand before anything is public. `POST fundraisers` creates the Fundraiser unconfirmed. The organiser's first read of the management link confirms the email and puts it in the coordinator's queue. A coordinator's approval then makes it live.

Until then `GET fundraisers/:slug` answers 404, and a Basket naming its slug counts for nothing.

An approval, of the page or of an edit, names the row's `updatedAt` as the coordinator's list showed it. It is refused if the organiser has changed the words since, so nothing goes public unread.

### Management link

The organiser has no account. The management token is derived from the Fundraiser's id and `BETTER_AUTH_SECRET` (`fundraiserToken`). The email job can therefore build the link while the row stores only the token's hash. Rotating that secret ends every management link.

The link is `<site>/gift-a-smile/fundraise/manage/#t=<token>`: the fragment keeps the token out of the website's request logs. On the dashboard the request-logging middleware replaces the token in the path with `:token`, and the route's own log names the path template.

### Organiser's phone

The organiser's phone is for the team only. Coordinators see it to reach the organiser; nothing is sent to it, WhatsApp included (owner decision). Every message to the organiser is an email.

### Edits and closing

Edits are re-approved. Before approval an edit changes the page itself, since nobody has read it yet. On a live page it waits as a pending edit that a coordinator applies or discards.

Close is final, by the organiser or a coordinator. A closed page is public, so closing one that was never approved deletes it instead; the management link then answers 404.

Closing the wishlist ends every Fundraiser. It deletes those still waiting for approval and emails each live one its final count. The job is `gift-a-smile-fundraiser-email`, which also sends the link and the approval.

### Names and counts

Names are chosen by the contributor. The page lists one entry per Basket: a first name when the donor chose it, otherwise "A friend", with a count of Wishes. No amount, surname or contact leaves, to the public or to the organiser.

Results count a Wish under Fundraisers only when its Basket came through an approved one.

## Company blocks

A Block is a number of Wishes a company pays for by bank transfer, or buys itself (in kind). The public feed shows its Wishes as taken and names no company.

### Assigning a Block

The written commitment holds the Wishes. Assigning a Block takes that many Available Wishes, optionally from one Neighbourhood, and holds them with no expiry (`block_id` on the Wish, no Basket). It is all or nothing, and only while the wishlist is draft or open. The amount is fixed from those Wishes' prices then.

### Bank transfer

Finance records the transfer (`finance.manage`): the bank reference, the date and optionally the company's PAN. The Wishes become Funded.

The dashboard does not create the donation or the 80G receipt from this step (owner decision). Finance records the donation from the bank credit and issues the receipt by hand under Income, through the existing donation flow ([bank statements](finance-bank-statements.md), [receipts](finance-receipts-and-returns.md)). So there is one path for bank money.

The PAN is encrypted with the Block's id as context and needs `DATA_ENCRYPTION_KEY` to be recorded. The list carries its last four characters only; the full value is an audited reveal for finance (`revealGiftBlockPan`).

### Cancelling and close

A company that withdraws is cancelled, not deleted. Cancelling an unpaid Block gives its Wishes back: Available at the Item's current price while the wishlist is draft or open, Covered afterwards. The Block stays on the list as Cancelled, takes no transfer, and its Fundraiser link ends. A paid Block cannot be cancelled; that money leaves through Income.

An unpaid Block is Covered at close. Its Wishes leave the Block and are paid from general funds. A transfer recorded afterwards is therefore refused, and no child waits on a company.

### Buying and Cards

A company's gift is paid for like a donor's. Unticking Bought returns a Wish to Funded when it has a Basket or a Block, and to Covered only when neither paid for it.

The company greeting replaces a donor's Message on its Cards, signed with the company's name, once a coordinator approves it. New words need approving again. Without approved words the Cards carry the standard greeting, still signed by the company.

### Company Fundraiser

A company Fundraiser is an ordinary Fundraiser a coordinator links to the Block by slug. Its page then carries the company's name and logo ([uploaded and served by the dashboard](gift-a-smile.md#photos-and-logos)) and counts the Block's Wishes once the transfer is recorded.

### In-kind Blocks

An in-kind Block is a company that buys the gifts and has them delivered to us (`kind = in_kind`).

It is added while the Campaign is a draft, with no Wishes. The import's optional Company column then gives it the children the company chose, matched to the Block's name ignoring case and spacing. A name with no in-kind Block skips the row. Its Wishes are Funded from the import and count as funded on the website.

It takes no transfer, PAN or receipt: no money reaches us. Its gifts are their own lines on the buying list, ticked when the delivery arrives, so our lines never buy them. Going back to draft ignores its Wishes. It can be cancelled, freeing its Wishes like an unpaid Block's, until any of its gifts has arrived.

### Export

The export (`/api/gift-block-export`) is a CSV for the company's CSR file: public id, age, Neighbourhood, Item and price per Wish. It carries no child's name.
