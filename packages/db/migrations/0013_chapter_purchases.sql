CREATE TABLE "chapter_purchases" (
	"id" uuid PRIMARY KEY NOT NULL,
	"payment_request_id" uuid NOT NULL,
	"media_asset_id" uuid NOT NULL,
	"buyer_user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "chapter_purchases" ADD CONSTRAINT "chapter_purchases_payment_request_id_payment_requests_id_fk" FOREIGN KEY ("payment_request_id") REFERENCES "public"."payment_requests"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chapter_purchases" ADD CONSTRAINT "chapter_purchases_media_asset_id_media_assets_id_fk" FOREIGN KEY ("media_asset_id") REFERENCES "public"."media_assets"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chapter_purchases" ADD CONSTRAINT "chapter_purchases_buyer_user_id_users_id_fk" FOREIGN KEY ("buyer_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "chapter_purchases_request_key" ON "chapter_purchases" USING btree ("payment_request_id");--> statement-breakpoint
CREATE INDEX "chapter_purchases_buyer_idx" ON "chapter_purchases" USING btree ("buyer_user_id","media_asset_id");