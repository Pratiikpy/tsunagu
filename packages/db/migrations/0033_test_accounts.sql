ALTER TABLE "users" ADD COLUMN "test_account" text;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_test_account" CHECK ("users"."test_account" IS NULL OR "users"."test_account" IN ('suite', 'handle', 'operator'));--> statement-breakpoint
-- Accounts the e2e and QA suites made before they sent their header: the handle carries the moment
-- it was made (isSuiteHandle in @tsunagu/core). Eight base-36 characters equal to the creation
-- millisecond within ten minutes, or "qa…" ending in its last six base-36 digits.
UPDATE "users" u SET "test_account" = 'handle'
WHERE u."test_account" IS NULL AND u."handle" IS NOT NULL AND (
  EXISTS (
    SELECT 1 FROM generate_series(1, length(u."handle") - 7) s
    WHERE substr(u."handle", s, 8) ~ '^[0-9a-z]{8}$'
      AND abs((SELECT sum((position(substr(u."handle", s + i - 1, 1) in '0123456789abcdefghijklmnopqrstuvwxyz') - 1)::numeric * power(36::numeric, 8 - i)) FROM generate_series(1, 8) i)
        - floor(extract(epoch from u."created_at") * 1000)) <= 600000
  )
  OR (u."handle" LIKE 'qa%' AND length(u."handle") >= 9 AND right(u."handle", 6) ~ '^[0-9a-z]{6}$' AND (
    SELECT least(d, 2176782336 - d) FROM (
      SELECT abs((SELECT sum((position(substr(right(u."handle", 6), i, 1) in '0123456789abcdefghijklmnopqrstuvwxyz') - 1)::numeric * power(36::numeric, 6 - i)) FROM generate_series(1, 6) i)
        - mod(floor(extract(epoch from u."created_at") * 1000)::numeric, 2176782336)) AS d
    ) x
  ) <= 600000)
);
