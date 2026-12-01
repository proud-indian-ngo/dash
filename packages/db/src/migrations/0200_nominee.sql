CREATE TABLE "private"."nominee" (
	"contact" text NOT NULL,
	"name" text NOT NULL,
	"relationship" text NOT NULL,
	"updated_at" timestamp NOT NULL,
	"user_id" text PRIMARY KEY NOT NULL
);
--> statement-breakpoint
ALTER TABLE "private"."nominee" ADD CONSTRAINT "nominee_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;