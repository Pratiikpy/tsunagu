ALTER TABLE "asks" ADD COLUMN "kind" text DEFAULT 'question' NOT NULL;--> statement-breakpoint
ALTER TABLE "asks" ADD COLUMN "slot_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "asks" ADD COLUMN "delivery_asset_id" uuid;--> statement-breakpoint
ALTER TABLE "asks" ADD COLUMN "declined_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "asks" ADD CONSTRAINT "asks_delivery_asset_id_media_assets_id_fk" FOREIGN KEY ("delivery_asset_id") REFERENCES "public"."media_assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "asks_block_slot_idx" ON "asks" USING btree ("block_id","slot_at");--> statement-breakpoint
ALTER TABLE "asks" ADD CONSTRAINT "asks_kind_valid" CHECK ("asks"."kind" in ('question', 'commission', 'booking'));--> statement-breakpoint
ALTER TABLE "asks" ADD CONSTRAINT "asks_booking_has_slot" CHECK (("asks"."kind" = 'booking') = ("asks"."slot_at" is not null));