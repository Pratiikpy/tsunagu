ALTER TYPE "public"."campaign_kind" ADD VALUE 'ask';--> statement-breakpoint
ALTER TABLE "asks" ALTER COLUMN "payment_request_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "asks" ADD COLUMN "campaign_id" uuid;--> statement-breakpoint
ALTER TABLE "asks" ADD COLUMN "answered_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "asks" ADD CONSTRAINT "asks_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE restrict ON UPDATE no action;