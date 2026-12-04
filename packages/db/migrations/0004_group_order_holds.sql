ALTER TABLE "campaign_participants" ADD COLUMN "pledge" jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "campaign_participants" ADD COLUMN "blame" jsonb;--> statement-breakpoint
ALTER TABLE "campaigns" ADD COLUMN "oracle_pubkey" text;--> statement-breakpoint
ALTER TABLE "campaigns" ADD COLUMN "oracle_nonce" text;--> statement-breakpoint
ALTER TABLE "campaigns" ADD COLUMN "creator_pledge_key" text;--> statement-breakpoint
ALTER TABLE "campaigns" ADD COLUMN "attestation" jsonb;--> statement-breakpoint
ALTER TABLE "payment_requests" ADD COLUMN "hash_algorithm" text DEFAULT 'ckb_hash' NOT NULL;