CREATE TABLE "private"."gift_photo" (
	"alt" text NOT NULL,
	"approved_at" timestamp,
	"approved_by" text,
	"campaign_id" uuid NOT NULL,
	"created_at" timestamp NOT NULL,
	"id" uuid PRIMARY KEY NOT NULL,
	"object_key" text NOT NULL,
	"uploaded_by" text
);
--> statement-breakpoint
ALTER TABLE "private"."gift_block" ADD COLUMN "logo_key" text;--> statement-breakpoint
ALTER TABLE "private"."gift_photo" ADD CONSTRAINT "gift_photo_approved_by_user_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "private"."gift_photo" ADD CONSTRAINT "gift_photo_campaign_id_gift_campaign_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "private"."gift_campaign"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "private"."gift_photo" ADD CONSTRAINT "gift_photo_uploaded_by_user_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "gift_photo_campaign_idx" ON "private"."gift_photo" USING btree ("campaign_id");--> statement-breakpoint
ALTER TABLE "private"."gift_block" DROP COLUMN "logo_url";--> statement-breakpoint
ALTER TABLE "private"."gift_campaign" DROP COLUMN "result_photos";