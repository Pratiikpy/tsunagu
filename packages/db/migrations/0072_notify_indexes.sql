-- The notify run reads these every minute ("landed since", fan outcomes, club months ending). Built
-- concurrently first on a large database with `pnpm -C packages/db index:concurrently` (ADR-206).
CREATE INDEX IF NOT EXISTS "payment_requests_paid_updated_idx" ON "payment_requests" USING btree ("updated_at") WHERE "payment_requests"."status" = 'paid';--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "campaign_participants_updated_idx" ON "campaign_participants" USING btree ("updated_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "memberships_period_end_idx" ON "memberships" USING btree ("current_period_end");
