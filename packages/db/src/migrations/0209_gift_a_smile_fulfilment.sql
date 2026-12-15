ALTER TABLE "private"."gift_basket" ADD COLUMN "handover_note_opt_out_at" timestamp;--> statement-breakpoint
ALTER TABLE "private"."gift_campaign" ADD COLUMN "delivery_note_sent_at" timestamp;--> statement-breakpoint
ALTER TABLE "private"."gift_campaign" ADD COLUMN "photos_url" text;--> statement-breakpoint
ALTER TABLE "private"."gift_campaign" ADD COLUMN "result_photos" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "private"."gift_campaign" ADD COLUMN "results_published_at" timestamp;--> statement-breakpoint
ALTER TABLE "private"."gift_wish" ADD COLUMN "bought_at" timestamp;--> statement-breakpoint
ALTER TABLE "private"."gift_wish" ADD COLUMN "handed_over_at" timestamp;--> statement-breakpoint
ALTER TABLE "private"."gift_wish" ADD COLUMN "substitute_note" text;