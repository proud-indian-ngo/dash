CREATE TYPE "private"."gift_attention_kind" AS ENUM('unmatched_payment', 'amount_mismatch', 'refund_failed', 'second_payment');--> statement-breakpoint
CREATE TYPE "private"."gift_attention_resolution" AS ENUM('assigned', 'kept', 'refunded');--> statement-breakpoint
CREATE TABLE "private"."gift_attention" (
	"amount_paise" bigint NOT NULL,
	"basket_id" uuid,
	"created_at" timestamp NOT NULL,
	"id" uuid PRIMARY KEY NOT NULL,
	"kind" "private"."gift_attention_kind" NOT NULL,
	"payment_id" text NOT NULL,
	"resolution" "private"."gift_attention_resolution",
	"resolved_at" timestamp,
	"resolved_by" text
);
--> statement-breakpoint
ALTER TABLE "private"."gift_attention" ADD CONSTRAINT "gift_attention_basket_id_gift_basket_id_fk" FOREIGN KEY ("basket_id") REFERENCES "private"."gift_basket"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "private"."gift_attention" ADD CONSTRAINT "gift_attention_resolved_by_user_id_fk" FOREIGN KEY ("resolved_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "gift_attention_kind_payment_uidx" ON "private"."gift_attention" USING btree ("kind","payment_id");--> statement-breakpoint
CREATE INDEX "gift_attention_open_idx" ON "private"."gift_attention" USING btree ("resolved_at");