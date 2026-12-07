ALTER TABLE "payment_requests" ADD COLUMN "held_at" timestamp with time zone;--> statement-breakpoint
-- Payments recorded before this column: the reconciler's own audit row for the move to held, else
-- (held or paid with no such row) the last update, which is when it reached that state.
UPDATE "payment_requests" SET "held_at" = COALESCE(
	(SELECT min(a."created_at") FROM "audit_log" a
		WHERE a."subject" = 'payment_request:' || "payment_requests"."id" AND a."action" = 'payment_status' AND a."after"->>'status' = 'held'),
	CASE WHEN "payment_requests"."status" IN ('held', 'paid') THEN "payment_requests"."updated_at" END);
