CREATE TYPE "private"."gift_basket_status" AS ENUM('open', 'paid', 'partly_refunded', 'refunded', 'expired');--> statement-breakpoint
CREATE TYPE "private"."gift_basket_wish_result" AS ENUM('pending', 'funded', 'refunded');--> statement-breakpoint
CREATE TYPE "private"."gift_message_status" AS ENUM('none', 'pending', 'approved', 'edited', 'dropped');--> statement-breakpoint
CREATE TYPE "private"."gift_sign_off_kind" AS ENUM('first_name', 'custom', 'friend');--> statement-breakpoint
CREATE TABLE "private"."gift_basket" (
	"address_line1" text,
	"address_line2" text,
	"amount_paise" bigint NOT NULL,
	"campaign_id" uuid NOT NULL,
	"city" text,
	"client_key" uuid,
	"created_at" timestamp NOT NULL,
	"donor_email" text NOT NULL,
	"donor_name" text NOT NULL,
	"donor_phone" text NOT NULL,
	"fundraiser_show_as" text,
	"fundraiser_slug" text,
	"hold_expires_at" timestamp NOT NULL,
	"id" uuid PRIMARY KEY NOT NULL,
	"message" text,
	"notice_accepted_at" timestamp NOT NULL,
	"notice_version" text NOT NULL,
	"order_ref" text NOT NULL,
	"paid_at" timestamp,
	"pan" text,
	"payment_id" text,
	"pincode" text,
	"razorpay_order_id" text,
	"refund_id" text,
	"refund_paise" bigint DEFAULT 0 NOT NULL,
	"sign_off_kind" "private"."gift_sign_off_kind" NOT NULL,
	"sign_off_text" text,
	"state" text,
	"status" "private"."gift_basket_status" DEFAULT 'open' NOT NULL,
	"updated_at" timestamp NOT NULL,
	"wants_80g" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "private"."gift_basket_wish" (
	"basket_id" uuid NOT NULL,
	"card_text" text,
	"message_status" "private"."gift_message_status" DEFAULT 'none' NOT NULL,
	"message_text" text,
	"price_paise" bigint NOT NULL,
	"result" "private"."gift_basket_wish_result" DEFAULT 'pending' NOT NULL,
	"wish_id" uuid NOT NULL,
	CONSTRAINT "gift_basket_wish_basket_id_wish_id_pk" PRIMARY KEY("basket_id","wish_id")
);
--> statement-breakpoint
ALTER TABLE "private"."gift_campaign" ADD COLUMN "programme_id" uuid;--> statement-breakpoint
ALTER TABLE "private"."gift_wish" ADD COLUMN "basket_id" uuid;--> statement-breakpoint
ALTER TABLE "private"."gift_wish" ADD COLUMN "paid_price_paise" bigint;--> statement-breakpoint
ALTER TABLE "private"."gift_basket" ADD CONSTRAINT "gift_basket_campaign_id_gift_campaign_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "private"."gift_campaign"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "private"."gift_basket_wish" ADD CONSTRAINT "gift_basket_wish_basket_id_gift_basket_id_fk" FOREIGN KEY ("basket_id") REFERENCES "private"."gift_basket"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "private"."gift_basket_wish" ADD CONSTRAINT "gift_basket_wish_wish_id_gift_wish_id_fk" FOREIGN KEY ("wish_id") REFERENCES "private"."gift_wish"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "gift_basket_order_ref_uidx" ON "private"."gift_basket" USING btree ("order_ref");--> statement-breakpoint
CREATE UNIQUE INDEX "gift_basket_razorpay_order_uidx" ON "private"."gift_basket" USING btree ("razorpay_order_id");--> statement-breakpoint
CREATE UNIQUE INDEX "gift_basket_client_key_uidx" ON "private"."gift_basket" USING btree ("client_key");--> statement-breakpoint
CREATE INDEX "gift_basket_open_hold_idx" ON "private"."gift_basket" USING btree ("status","hold_expires_at");--> statement-breakpoint
CREATE INDEX "gift_basket_wish_wish_idx" ON "private"."gift_basket_wish" USING btree ("wish_id");--> statement-breakpoint
ALTER TABLE "private"."gift_campaign" ADD CONSTRAINT "gift_campaign_programme_id_programme_id_fk" FOREIGN KEY ("programme_id") REFERENCES "public"."programme"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "private"."gift_wish" ADD CONSTRAINT "gift_wish_basket_id_gift_basket_id_fk" FOREIGN KEY ("basket_id") REFERENCES "private"."gift_basket"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "gift_wish_basket_idx" ON "private"."gift_wish" USING btree ("basket_id");