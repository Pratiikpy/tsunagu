ALTER TABLE "campaigns" DROP CONSTRAINT "campaigns_target_range";--> statement-breakpoint
CREATE INDEX "asks_campaign_idx" ON "asks" USING btree ("campaign_id");--> statement-breakpoint
CREATE INDEX "campaign_participants_campaign_idx" ON "campaign_participants" USING btree ("campaign_id");--> statement-breakpoint
CREATE INDEX "campaigns_status_idx" ON "campaigns" USING btree ("status");--> statement-breakpoint
CREATE INDEX "campaigns_block_idx" ON "campaigns" USING btree ("block_id");--> statement-breakpoint
CREATE INDEX "invoices_request_idx" ON "invoices" USING btree ("payment_request_id");--> statement-breakpoint
CREATE INDEX "keepsakes_status_proxy_idx" ON "keepsakes" USING btree ("status","proxy_reserved_until");--> statement-breakpoint
CREATE UNIQUE INDEX "keepsakes_live_proxy_key" ON "keepsakes" USING btree ("proxy_out_point") WHERE "keepsakes"."proxy_out_point" IS NOT NULL AND "keepsakes"."status" IN ('preparing', 'minting');--> statement-breakpoint
CREATE INDEX "ledger_members_user_idx" ON "ledger_members" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "memberships_member_idx" ON "memberships" USING btree ("member_user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "payment_requests_anonymous_idempotency_key" ON "payment_requests" USING btree ("idempotency_key") WHERE "payment_requests"."payer_user_id" IS NULL;--> statement-breakpoint
CREATE INDEX "payment_requests_open_updated_idx" ON "payment_requests" USING btree ("updated_at") WHERE "payment_requests"."status" IN ('open', 'waiting', 'held');--> statement-breakpoint
CREATE INDEX "payment_requests_block_idx" ON "payment_requests" USING btree ("block_id");--> statement-breakpoint
CREATE INDEX "split_payouts_request_idx" ON "split_payouts" USING btree ("payment_request_id");--> statement-breakpoint
ALTER TABLE "asks" ADD CONSTRAINT "asks_status" CHECK ("asks"."status" IN ('open', 'answered', 'declined'));--> statement-breakpoint
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_group_order_target" CHECK ("campaigns"."kind" <> 'group_order' OR "campaigns"."target_count" IS NOT NULL);--> statement-breakpoint
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_goal_target" CHECK ("campaigns"."kind" <> 'goal' OR "campaigns"."target_amount" IS NOT NULL);--> statement-breakpoint
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_target_range" CHECK ("campaigns"."target_count" IS NULL OR ("campaigns"."target_count" BETWEEN 2 AND 60));--> statement-breakpoint
ALTER TABLE "hash_pool" ADD CONSTRAINT "hash_pool_hash_algorithm" CHECK ("hash_pool"."hash_algorithm" IN ('ckb_hash', 'sha256'));--> statement-breakpoint
ALTER TABLE "ledger_settlements" ADD CONSTRAINT "ledger_settlements_amount_positive" CHECK ("ledger_settlements"."amount" > 0);--> statement-breakpoint
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_months_paid" CHECK ("memberships"."months_paid" >= 0);--> statement-breakpoint
ALTER TABLE "payment_requests" ADD CONSTRAINT "payment_requests_hash_algorithm" CHECK ("payment_requests"."hash_algorithm" IN ('ckb_hash', 'sha256'));--> statement-breakpoint
ALTER TABLE "payment_requests" ADD CONSTRAINT "payment_requests_purpose" CHECK ("payment_requests"."purpose" IN ('tip', 'shop_item', 'unlock', 'invoice', 'membership', 'group_order', 'goal', 'ask', 'split_payout', 'metered', 'settle_up', 'api_call'));--> statement-breakpoint
ALTER TABLE "shop_orders" ADD CONSTRAINT "shop_orders_quantity" CHECK ("shop_orders"."quantity" >= 1);