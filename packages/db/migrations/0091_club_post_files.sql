CREATE TABLE "club_post_keys" (
	"media_asset_id" uuid PRIMARY KEY NOT NULL,
	"block_id" uuid NOT NULL,
	"sealed_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "club_post_keys" ADD CONSTRAINT "club_post_keys_media_asset_id_media_assets_id_fk" FOREIGN KEY ("media_asset_id") REFERENCES "public"."media_assets"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "club_post_keys" ADD CONSTRAINT "club_post_keys_block_id_blocks_id_fk" FOREIGN KEY ("block_id") REFERENCES "public"."blocks"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "club_post_keys_block_idx" ON "club_post_keys" USING btree ("block_id");
