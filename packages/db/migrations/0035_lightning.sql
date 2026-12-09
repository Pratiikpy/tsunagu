-- Pay with Bitcoin Lightning (PLAN 10.1). Written to be safe to run on a database that already has
-- these objects: the dev database ran this migration under an earlier number before it was renumbered.
CREATE TABLE IF NOT EXISTS "lightning_orders" (
	"payment_request_id" uuid PRIMARY KEY NOT NULL,
	"access_key_hash" text NOT NULL,
	"client_key" text NOT NULL,
	"bolt11" text NOT NULL,
	"amount_sats" numeric(39, 0) NOT NULL,
	"fee_sats" numeric(39, 0) NOT NULL,
	"cch_status" text DEFAULT 'Pending' NOT NULL,
	"fan_paid_at" timestamp with time zone,
	"price_asset" text NOT NULL,
	"price_amount" numeric(39, 0) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "lightning_payouts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"payment_hash" text NOT NULL,
	"destination" text NOT NULL,
	"fiber_invoice" text NOT NULL,
	"amount_sats" numeric(39, 0) NOT NULL,
	"fee_sats" numeric(39, 0) NOT NULL,
	"cch_status" text DEFAULT 'Pending' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "hash_pool" ADD COLUMN IF NOT EXISTS "hash_algorithm" text DEFAULT 'ckb_hash' NOT NULL;--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "lightning_orders" ADD CONSTRAINT "lightning_orders_payment_request_id_payment_requests_id_fk" FOREIGN KEY ("payment_request_id") REFERENCES "public"."payment_requests"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "lightning_payouts" ADD CONSTRAINT "lightning_payouts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "lightning_orders_client_idx" ON "lightning_orders" USING btree ("client_key");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "lightning_payouts_hash_key" ON "lightning_payouts" USING btree ("payment_hash");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "lightning_payouts_user_idx" ON "lightning_payouts" USING btree ("user_id");
