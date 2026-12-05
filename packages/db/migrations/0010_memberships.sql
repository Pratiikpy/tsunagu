ALTER TABLE "memberships" ALTER COLUMN "current_period_end" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "memberships" ADD COLUMN "months_paid" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "memberships_block_member_key" ON "memberships" USING btree ("block_id","member_user_id");--> statement-breakpoint
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_status" CHECK ("memberships"."status" IN ('active', 'cancelled'));