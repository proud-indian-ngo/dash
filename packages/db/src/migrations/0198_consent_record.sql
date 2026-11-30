CREATE TYPE "private"."consent_channel" AS ENUM('sign_up', 'consent_prompt', 'settings');--> statement-breakpoint
CREATE TYPE "private"."consent_purpose" AS ENUM('account', 'age_18_plus', 'whatsapp_groups', 'analytics', 'photos');--> statement-breakpoint
CREATE TABLE "private"."consent_record" (
	"channel" "private"."consent_channel" NOT NULL,
	"granted" boolean NOT NULL,
	"id" uuid PRIMARY KEY NOT NULL,
	"notice_version" text NOT NULL,
	"purpose" "private"."consent_purpose" NOT NULL,
	"recorded_at" timestamp NOT NULL,
	"user_id" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "private"."consent_record" ADD CONSTRAINT "consent_record_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "consent_record_user_idx" ON "private"."consent_record" USING btree ("user_id","recorded_at");