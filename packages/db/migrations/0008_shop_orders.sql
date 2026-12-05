ALTER TABLE "shop_orders" ADD COLUMN "delivery" jsonb;--> statement-breakpoint
ALTER TABLE "shop_orders" ADD COLUMN "sent_note" text;--> statement-breakpoint
ALTER TABLE "shop_orders" ADD COLUMN "sent_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "shop_orders" ADD COLUMN "received_at" timestamp with time zone;--> statement-breakpoint
CREATE UNIQUE INDEX "shop_orders_request_key" ON "shop_orders" USING btree ("payment_request_id");--> statement-breakpoint
CREATE INDEX "shop_orders_block_idx" ON "shop_orders" USING btree ("block_id");--> statement-breakpoint
ALTER TABLE "shop_orders" ADD CONSTRAINT "shop_orders_fulfilment" CHECK ("shop_orders"."fulfilment_status" IN ('new', 'sent', 'received'));