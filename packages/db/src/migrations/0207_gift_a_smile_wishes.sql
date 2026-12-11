CREATE TYPE "private"."gift_campaign_status" AS ENUM('draft', 'open', 'closed', 'handed_over');--> statement-breakpoint
CREATE TYPE "private"."gift_wish_state" AS ENUM('available', 'held', 'funded', 'covered', 'bought', 'handed_over');--> statement-breakpoint
CREATE TABLE "private"."gift_campaign" (
	"closes_at" timestamp NOT NULL,
	"created_at" timestamp NOT NULL,
	"created_by" text,
	"handover_dates" date[] DEFAULT '{}'::date[] NOT NULL,
	"id" uuid PRIMARY KEY NOT NULL,
	"opens_at" timestamp NOT NULL,
	"slug" text NOT NULL,
	"status" "private"."gift_campaign_status" DEFAULT 'draft' NOT NULL,
	"title" text NOT NULL,
	"updated_at" timestamp NOT NULL
);
--> statement-breakpoint
CREATE TABLE "private"."gift_item" (
	"campaign_id" uuid NOT NULL,
	"id" uuid PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"price_paise" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "private"."gift_wish" (
	"age" integer NOT NULL,
	"campaign_id" uuid NOT NULL,
	"created_at" timestamp NOT NULL,
	"id" uuid PRIMARY KEY NOT NULL,
	"item" text NOT NULL,
	"neighbourhood" text NOT NULL,
	"price_paise" bigint NOT NULL,
	"public_id" text NOT NULL,
	"state" "private"."gift_wish_state" DEFAULT 'available' NOT NULL,
	"updated_at" timestamp NOT NULL,
	"withdrawn_at" timestamp
);
--> statement-breakpoint
CREATE TABLE "private"."gift_wish_child" (
	"centre" text NOT NULL,
	"class_name" text NOT NULL,
	"first_name" text NOT NULL,
	"full_name" text NOT NULL,
	"gender" text NOT NULL,
	"wish_id" uuid PRIMARY KEY NOT NULL
);
--> statement-breakpoint
ALTER TABLE "private"."gift_campaign" ADD CONSTRAINT "gift_campaign_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "private"."gift_item" ADD CONSTRAINT "gift_item_campaign_id_gift_campaign_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "private"."gift_campaign"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "private"."gift_wish" ADD CONSTRAINT "gift_wish_campaign_id_gift_campaign_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "private"."gift_campaign"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "private"."gift_wish_child" ADD CONSTRAINT "gift_wish_child_wish_id_gift_wish_id_fk" FOREIGN KEY ("wish_id") REFERENCES "private"."gift_wish"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "gift_campaign_slug_uidx" ON "private"."gift_campaign" USING btree ("slug");--> statement-breakpoint
CREATE UNIQUE INDEX "gift_item_campaign_name_uidx" ON "private"."gift_item" USING btree ("campaign_id",lower("name"));--> statement-breakpoint
CREATE UNIQUE INDEX "gift_wish_public_id_uidx" ON "private"."gift_wish" USING btree ("public_id");--> statement-breakpoint
CREATE INDEX "gift_wish_campaign_state_idx" ON "private"."gift_wish" USING btree ("campaign_id","state");