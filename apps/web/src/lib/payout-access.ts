/**
 * Who may reveal a reimbursement's or advance payment's full payee account
 * number and UPI ID: the claimant, and those who pay them. Finance pays and
 * then approves with the screenshot, so `requests.approve` holders qualify,
 * as do `finance.view_sensitive` holders, as for vendor bank accounts. The
 * server enforces this; screens use it to offer Reveal.
 */
export function canRevealRequestPayout(
  permissions: readonly string[],
  userId: string,
  claimantId: string
): boolean {
  return (
    claimantId === userId ||
    permissions.includes("requests.approve") ||
    permissions.includes("finance.view_sensitive")
  );
}
