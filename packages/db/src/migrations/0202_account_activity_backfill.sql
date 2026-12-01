-- Sign-ins weren't recorded before account_activity existed, and the nightly
-- retention job deletes sessions older than 13 months. Seed each account's
-- last sign-in from its newest session; an account with none left gets now,
-- so nobody is judged inactive from evidence that has been deleted.
INSERT INTO "private"."account_activity" ("user_id", "last_sign_in_at")
SELECT u."id", coalesce(max(s."updated_at"), now())
FROM "user" u
LEFT JOIN "session" s ON s."user_id" = u."id" AND s."impersonated_by" IS NULL
GROUP BY u."id"
ON CONFLICT ("user_id") DO NOTHING;
