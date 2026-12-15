CREATE TABLE "private"."gift_block" (
	"amount_paise" bigint NOT NULL,
	"bank_reference" text,
	"campaign_id" uuid NOT NULL,
	"cancelled_at" timestamp,
	"commitment_date" date NOT NULL,
	"commitment_reference" text NOT NULL,
	"company_name" text NOT NULL,
	"created_at" timestamp NOT NULL,
	"fundraiser_id" uuid,
	"greeting_approved_at" timestamp,
	"greeting_text" text,
	"id" uuid PRIMARY KEY NOT NULL,
	"logo_url" text,
	"pan" text,
	"pan_last4" text,
	"received_on" date,
	"updated_at" timestamp NOT NULL,
	"wish_count" integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE "private"."gift_wish" ADD COLUMN "block_id" uuid;--> statement-breakpoint
ALTER TABLE "private"."gift_block" ADD CONSTRAINT "gift_block_campaign_id_gift_campaign_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "private"."gift_campaign"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "private"."gift_block" ADD CONSTRAINT "gift_block_fundraiser_id_gift_fundraiser_id_fk" FOREIGN KEY ("fundraiser_id") REFERENCES "private"."gift_fundraiser"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "gift_block_campaign_idx" ON "private"."gift_block" USING btree ("campaign_id");--> statement-breakpoint
ALTER TABLE "private"."gift_wish" ADD CONSTRAINT "gift_wish_block_id_gift_block_id_fk" FOREIGN KEY ("block_id") REFERENCES "private"."gift_block"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "gift_wish_block_idx" ON "private"."gift_wish" USING btree ("block_id");