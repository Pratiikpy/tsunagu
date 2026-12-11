ALTER TYPE "public"."block_type" ADD VALUE IF NOT EXISTS 'link';--> statement-breakpoint
CREATE TABLE "discount_codes" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"block_id" uuid,
	"code" text NOT NULL,
	"kind" text NOT NULL,
	"percent" integer,
	"amount" numeric(39, 0),
	"currency" text NOT NULL,
	"max_uses" integer,
	"expires_at" timestamp with time zone,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "discount_codes_code_format" CHECK ("discount_codes"."code" ~ '^[A-Z0-9-]{3,20}$'),
	CONSTRAINT "discount_codes_kind" CHECK (("discount_codes"."kind" = 'percent' AND "discount_codes"."percent" BETWEEN 1 AND 90 AND "discount_codes"."amount" IS NULL) OR ("discount_codes"."kind" = 'fixed' AND "discount_codes"."amount" > 0 AND "discount_codes"."percent" IS NULL)),
	CONSTRAINT "discount_codes_max_uses" CHECK ("discount_codes"."max_uses" IS NULL OR "discount_codes"."max_uses" BETWEEN 1 AND 100000),
	CONSTRAINT "discount_codes_currency" CHECK ("discount_codes"."currency" ~ '^[a-z]{3,4}$')
);
--> statement-breakpoint
ALTER TABLE "discount_codes" ADD CONSTRAINT "discount_codes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "discount_codes" ADD CONSTRAINT "discount_codes_block_id_blocks_id_fk" FOREIGN KEY ("block_id") REFERENCES "public"."blocks"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "discount_codes_user_code_key" ON "discount_codes" USING btree ("user_id","code");
--> statement-breakpoint
CREATE TABLE "shop_order_details" (
	"order_id" uuid PRIMARY KEY NOT NULL,
	"block_id" uuid NOT NULL,
	"variant_id" text,
	"variant_label" text,
	"discount_code_id" uuid,
	"discount_code" text,
	"discount_amount" numeric(39, 0),
	"list_total" numeric(39, 0) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shop_order_details_discount" CHECK (("shop_order_details"."discount_code" IS NULL AND "shop_order_details"."discount_amount" IS NULL) OR ("shop_order_details"."discount_code" IS NOT NULL AND "shop_order_details"."discount_amount" > 0)),
	CONSTRAINT "shop_order_details_variant" CHECK (("shop_order_details"."variant_id" IS NULL) = ("shop_order_details"."variant_label" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "shop_order_details" ADD CONSTRAINT "shop_order_details_order_id_shop_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."shop_orders"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "shop_order_details" ADD CONSTRAINT "shop_order_details_block_id_blocks_id_fk" FOREIGN KEY ("block_id") REFERENCES "public"."blocks"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "shop_order_details" ADD CONSTRAINT "shop_order_details_discount_code_id_discount_codes_id_fk" FOREIGN KEY ("discount_code_id") REFERENCES "public"."discount_codes"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "shop_order_details_variant_idx" ON "shop_order_details" USING btree ("block_id","variant_id");
--> statement-breakpoint
CREATE INDEX "shop_order_details_code_idx" ON "shop_order_details" USING btree ("discount_code_id");
