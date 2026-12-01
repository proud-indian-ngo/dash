CREATE TABLE "private"."r2_backup_tombstone" (
	"id" uuid PRIMARY KEY NOT NULL,
	"key" text NOT NULL,
	"missing_since" timestamp NOT NULL,
	CONSTRAINT "r2_backup_tombstone_key_unique" UNIQUE("key")
);
