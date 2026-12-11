# Gift a Smile fundraisers

> **Load when**: Fundraiser, organiser, management link, `/api/gift-a-smile/fundraisers`, `/gift-a-smile/fundraisers`.
> **Related**: [gift-a-smile.md](gift-a-smile.md) holds the rules for Wishes, checkout and refunds; terms in [CONTEXT.md](../../CONTEXT.md#gift-a-smile)

## Fundraisers

A Fundraiser is a donor-made page that counts Wishes. It holds no money and reserves no Wishes: a Basket names it by slug, and its progress is counted from Baskets whose Wishes are still funded, so a refund lowers it.

- **Two gates before anything is public.** `POST fundraisers` creates it unconfirmed. The organiser's first read of the management link confirms the email and puts it in the coordinator's queue; a coordinator's approval makes it live. Until then `GET fundraisers/:slug` answers 404, and a Basket naming its slug counts for nothing. An approval, of the page or of an edit, names the row's `updatedAt` as the coordinator's list showed it and is refused if the organiser has changed the words since, so nothing goes public unread.
- **The organiser has no account.** The management token is derived from the Fundraiser's id and `BETTER_AUTH_SECRET` (`fundraiserToken`), so the email job can build the link while the row stores only the token's hash. Rotating that secret ends every management link. The link is `<site>/gift-a-smile/fundraise/manage/#t=<token>`: the fragment keeps the token out of the website's request logs. On the dashboard the request-logging middleware replaces the token in the path with `:token`, and the route's own log names the path template.
- **Edits are re-approved.** Before approval an edit changes the page itself, since nobody has read it yet. On a live page it waits as a pending edit that a coordinator applies or discards. Close is final, by the organiser or a coordinator. A closed page is public, so closing one that was never approved deletes it instead; the management link then answers 404.
- **Names are chosen by the contributor.** The page lists one entry per Basket: a first name when the donor chose it, otherwise "A friend", with a count of Wishes. No amount, surname or contact leaves, to the public or to the organiser.
- **Closing the wishlist ends every Fundraiser:** it deletes those still waiting for approval and emails each live one its final count (`gift-a-smile-fundraiser-email`, which also sends the link and the approval).
- **Results count a Wish under Fundraisers** only when its Basket came through an approved one.
