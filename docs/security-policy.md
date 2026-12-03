# Security policy

How Proud Indian keeps the personal data in the dashboard and its services safe. It covers everyone who holds an admin role in the dashboard or access to its infrastructure: the server and its hosting panel, the database and its backups, R2, Cloudflare, Immich, PostHog, the email and WhatsApp providers, and the GitHub repository. Section 8(5) of the Digital Personal Data Protection Act and Rule 6 of its Rules require reasonable safeguards; this page is how we meet them. The trustees name a **security lead** in their register; the security lead owns this policy and reviews it every January.

## Access

- Give each person the least access their work needs. Admin roles (`super_admin`, `admin`, `finance_admin`) and infrastructure accounts go only to people whose work needs them, with the security lead's agreement.
- Every admin role signs in with an authenticator app as a second factor; the dashboard enforces it. Keep `admin` and `finance_admin` required in Settings > Roles (`super_admin` always is), and require it for any custom role that can see personal data in bulk or move money. Use a second factor on every infrastructure account that offers one.
- Use your own account. Don't share passwords, dashboard sessions or provider logins; where a provider has only one login, keep it in a password manager the security lead controls.
- Before getting an admin role, a person agrees in writing to keep what they see confidential, to use it only for Proud Indian's work, and to follow this page.

## Reviews and leavers

- **Every quarter**, the security lead lists who holds each admin role and each infrastructure account, removes what is no longer needed, and records the review in the compliance calendar.
- **Within 7 days of someone leaving a role**, remove their admin role or deactivate their account, revoke their infrastructure accounts and tokens, and rotate any shared secret they could read. Rotating `DATA_ENCRYPTION_KEY` is not possible without losing data ([env-and-secrets](architecture/env-and-secrets.md)), so production env access is limited to the smallest group.

## Handling personal data

- Personal data stays in the dashboard. Don't copy it into personal drives, spreadsheets, chats or email unless the work needs it; delete the copy when the work is done.
- Bank account numbers, UPI IDs, PANs and donor identifiers are stored encrypted and shown masked. Reveal one only to make or check a payment or filing; each reveal is recorded in the audit log.
- Children's details and photos follow the parental consent and photo process. Never publish a child's name with their photo.
- Exports (the CA workbook, audit pack, donations return and personal data exports) are recorded in the audit log. Store them only where the trust's documents are kept and delete working copies after use.
- A new service that will hold personal data needs the trustees' approval first, and goes on the processor register.

## Devices

Devices used for admin work need a screen lock, current operating system updates and disk encryption. Sign out of the dashboard on shared devices. Report a lost or stolen device to the security lead at once, so its sessions can be revoked.

## Monitoring

Every month the security lead reads the audit log's reveals and exports and follows up anything unexpected. Errors and alerts are covered in [observability](architecture/observability.md).

## Backups

The database is backed up daily and the R2 bucket nightly to a separate bucket ([backups](backups.md)). Keep `DATA_ENCRYPTION_KEY` and the other secrets outside the database backup. Test a restore every quarter and record the result in the compliance calendar.

## Incidents

Anyone who suspects personal data has been lost, exposed, changed or made unavailable tells the security lead at once, whatever the size: a wrong email recipient, a shared link, a lost phone or a server compromise. Don't delete logs or evidence. The security lead contains it and decides on notices; the law requires telling affected people and the Data Protection Board without delay, and the Board in detail within 72 hours.
