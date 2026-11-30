CREATE TYPE "private"."data_rights_channel" AS ENUM('dashboard', 'email', 'other');--> statement-breakpoint
CREATE TYPE "private"."data_rights_kind" AS ENUM('access', 'correction', 'erasure', 'withdrawal', 'nomination', 'grievance');--> statement-breakpoint
CREATE TYPE "private"."data_rights_status" AS ENUM('open', 'done', 'refused');--> statement-breakpoint
CREATE TABLE "private"."data_rights_request" (
	"channel" "private"."data_rights_channel" NOT NULL,
	"closed_at" timestamp,
	"closed_by" text,
	"created_by" text,
	"details" text,
	"id" uuid PRIMARY KEY NOT NULL,
	"kind" "private"."data_rights_kind" NOT NULL,
	"outcome" text,
	"received_at" timestamp NOT NULL,
	"requester_contact" text NOT NULL,
	"requester_name" text NOT NULL,
	"status" "private"."data_rights_status" NOT NULL,
	"user_id" text
);
--> statement-breakpoint
ALTER TABLE "private"."data_rights_request" ADD CONSTRAINT "data_rights_request_closed_by_user_id_fk" FOREIGN KEY ("closed_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "private"."data_rights_request" ADD CONSTRAINT "data_rights_request_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "private"."data_rights_request" ADD CONSTRAINT "data_rights_request_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "data_rights_request_received_idx" ON "private"."data_rights_request" USING btree ("received_at");--> statement-breakpoint
CREATE INDEX "data_rights_request_user_idx" ON "private"."data_rights_request" USING btree ("user_id");