ALTER TABLE "payment_requests" DROP CONSTRAINT "payment_requests_purpose";--> statement-breakpoint
ALTER TABLE "payment_requests" ADD CONSTRAINT "payment_requests_purpose" CHECK ("payment_requests"."purpose" IN ('tip', 'shop_item', 'unlock', 'invoice', 'membership', 'group_order', 'goal', 'ask', 'split_payout', 'metered', 'settle_up', 'api_call', 'refund'));
