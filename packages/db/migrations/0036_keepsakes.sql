CREATE TABLE "keepsake_challenges" (
	"id" uuid PRIMARY KEY NOT NULL,
	"keepsake_id" uuid NOT NULL,
	"nonce" text NOT NULL,
	"message" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "keepsake_clusters" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"network" text NOT NULL,
	"cluster_id" text NOT NULL,
	"tx_hash" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "keepsake_clusters_status" CHECK ("keepsake_clusters"."status" IN ('pending', 'live', 'failed')),
	CONSTRAINT "keepsake_clusters_network" CHECK ("keepsake_clusters"."network" IN ('dev', 'testnet', 'mainnet'))
);
--> statement-breakpoint
CREATE TABLE "keepsake_events" (
	"id" uuid PRIMARY KEY NOT NULL,
	"keepsake_id" uuid NOT NULL,
	"action" text NOT NULL,
	"tx_hash" text,
	"holder_args" text,
	"user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "keepsake_events_action" CHECK ("keepsake_events"."action" IN ('mint', 'gift', 'melt', 'open', 'refused'))
);
--> statement-breakpoint
CREATE TABLE "keepsakes" (
	"id" uuid PRIMARY KEY NOT NULL,
	"payment_request_id" uuid NOT NULL,
	"owner_user_id" uuid NOT NULL,
	"creator_user_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"network" text NOT NULL,
	"status" text DEFAULT 'preparing' NOT NULL,
	"content" text NOT NULL,
	"item_descriptor" text NOT NULL,
	"capacity" numeric(39, 0) NOT NULL,
	"buyer_lock" jsonb NOT NULL,
	"proxy_out_point" text,
	"proxy_reserved_until" timestamp with time zone,
	"spore_id" text,
	"mint_tx_hash" text,
	"secret_ciphertext" text,
	"valid_until" timestamp with time zone,
	"last_tx_hash" text,
	"last_action" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "keepsakes_kind" CHECK ("keepsakes"."kind" IN ('unlock', 'membership', 'edition')),
	CONSTRAINT "keepsakes_status" CHECK ("keepsakes"."status" IN ('preparing', 'minting', 'live', 'melted', 'failed')),
	CONSTRAINT "keepsakes_network" CHECK ("keepsakes"."network" IN ('dev', 'testnet', 'mainnet')),
	CONSTRAINT "keepsakes_last_action" CHECK ("keepsakes"."last_action" IS NULL OR "keepsakes"."last_action" IN ('mint', 'gift', 'melt'))
);
--> statement-breakpoint
ALTER TABLE "keepsake_challenges" ADD CONSTRAINT "keepsake_challenges_keepsake_id_keepsakes_id_fk" FOREIGN KEY ("keepsake_id") REFERENCES "public"."keepsakes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "keepsake_clusters" ADD CONSTRAINT "keepsake_clusters_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "keepsake_events" ADD CONSTRAINT "keepsake_events_keepsake_id_keepsakes_id_fk" FOREIGN KEY ("keepsake_id") REFERENCES "public"."keepsakes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "keepsake_events" ADD CONSTRAINT "keepsake_events_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "keepsakes" ADD CONSTRAINT "keepsakes_payment_request_id_payment_requests_id_fk" FOREIGN KEY ("payment_request_id") REFERENCES "public"."payment_requests"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "keepsakes" ADD CONSTRAINT "keepsakes_owner_user_id_users_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "keepsakes" ADD CONSTRAINT "keepsakes_creator_user_id_users_id_fk" FOREIGN KEY ("creator_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "keepsake_challenges_nonce_key" ON "keepsake_challenges" USING btree ("nonce");--> statement-breakpoint
CREATE INDEX "keepsake_events_keepsake_idx" ON "keepsake_events" USING btree ("keepsake_id");--> statement-breakpoint
CREATE UNIQUE INDEX "keepsakes_request_key" ON "keepsakes" USING btree ("payment_request_id");--> statement-breakpoint
CREATE UNIQUE INDEX "keepsakes_spore_key" ON "keepsakes" USING btree ("spore_id");--> statement-breakpoint
CREATE INDEX "keepsakes_creator_idx" ON "keepsakes" USING btree ("creator_user_id");