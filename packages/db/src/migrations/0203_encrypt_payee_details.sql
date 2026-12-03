ALTER TABLE "bank_account" DROP CONSTRAINT "bank_account_payout_chk";--> statement-breakpoint
ALTER TABLE "advance_payment" ADD COLUMN "bank_account_number_encrypted" text;--> statement-breakpoint
ALTER TABLE "advance_payment" ADD COLUMN "bank_account_number_last4" text;--> statement-breakpoint
ALTER TABLE "advance_payment" ADD COLUMN "bank_account_upi_id_encrypted" text;--> statement-breakpoint
ALTER TABLE "advance_payment" ADD COLUMN "bank_account_upi_id_masked" text;--> statement-breakpoint
ALTER TABLE "bank_account" ADD COLUMN "account_number_encrypted" text;--> statement-breakpoint
ALTER TABLE "bank_account" ADD COLUMN "account_number_last4" text;--> statement-breakpoint
ALTER TABLE "bank_account" ADD COLUMN "upi_id_encrypted" text;--> statement-breakpoint
ALTER TABLE "bank_account" ADD COLUMN "upi_id_masked" text;--> statement-breakpoint
ALTER TABLE "reimbursement" ADD COLUMN "bank_account_number_encrypted" text;--> statement-breakpoint
ALTER TABLE "reimbursement" ADD COLUMN "bank_account_number_last4" text;--> statement-breakpoint
ALTER TABLE "reimbursement" ADD COLUMN "bank_account_upi_id_encrypted" text;--> statement-breakpoint
ALTER TABLE "reimbursement" ADD COLUMN "bank_account_upi_id_masked" text;--> statement-breakpoint
ALTER TABLE "bank_account" ADD CONSTRAINT "bank_account_payout_chk" CHECK ((coalesce(account_number_encrypted, account_number) IS NULL) = (ifsc_code IS NULL) AND (coalesce(account_number_encrypted, account_number, upi_id_encrypted, upi_id) IS NOT NULL));