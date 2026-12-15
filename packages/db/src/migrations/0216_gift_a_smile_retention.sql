ALTER TABLE "private"."gift_basket" ALTER COLUMN "donor_email" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "private"."gift_basket" ALTER COLUMN "donor_phone" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "private"."gift_fundraiser" ALTER COLUMN "organiser_email" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "private"."gift_fundraiser" ALTER COLUMN "organiser_phone" DROP NOT NULL;