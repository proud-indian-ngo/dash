CREATE TYPE "private"."gift_fundraiser_status" AS ENUM('unconfirmed', 'pending', 'live', 'closed');--> statement-breakpoint
CREATE TABLE "private"."gift_fundraiser" (
	"campaign_id" uuid NOT NULL,
	"created_at" timestamp NOT NULL,
	"email_confirmed_at" timestamp,
	"goal_wishes" integer NOT NULL,
	"id" uuid PRIMARY KEY NOT NULL,
	"organiser_email" text NOT NULL,
	"organiser_name" text NOT NULL,
	"organiser_phone" text NOT NULL,
	"pending_story" text,
	"pending_title" text,
	"slug" text NOT NULL,
	"status" "private"."gift_fundraiser_status" DEFAULT 'unconfirmed' NOT NULL,
	"story" text NOT NULL,
	"title" text NOT NULL,
	"token_hash" text NOT NULL,
	"updated_at" timestamp NOT NULL
);
--> statement-breakpoint
ALTER TABLE "private"."gift_fundraiser" ADD CONSTRAINT "gift_fundraiser_campaign_id_gift_campaign_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "private"."gift_campaign"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "gift_fundraiser_slug_uidx" ON "private"."gift_fundraiser" USING btree ("slug");--> statement-breakpoint
CREATE UNIQUE INDEX "gift_fundraiser_token_uidx" ON "private"."gift_fundraiser" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "gift_fundraiser_campaign_status_idx" ON "private"."gift_fundraiser" USING btree ("campaign_id","status");