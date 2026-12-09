CREATE TABLE "onboarding" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"network" text NOT NULL,
	"wallet_kind" text,
	"wallet_address" text,
	"faucet_claimed_at" timestamp with time zone,
	"faucet_claim_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "onboarding_network" CHECK ("onboarding"."network" IN ('dev', 'testnet', 'mainnet')),
	CONSTRAINT "onboarding_wallet_kind" CHECK ("onboarding"."wallet_kind" IS NULL OR "onboarding"."wallet_kind" IN ('joyid', 'test-key', 'dev-funder'))
);
--> statement-breakpoint
CREATE TABLE "onboarding_events" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"step" text NOT NULL,
	"outcome" text NOT NULL,
	"network" text NOT NULL,
	"detail" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "onboarding_events_step" CHECK ("onboarding_events"."step" IN ('started', 'wallet', 'money', 'pocket', 'faucet', 'balance')),
	CONSTRAINT "onboarding_events_outcome" CHECK ("onboarding_events"."outcome" IN ('reached', 'done', 'failed')),
	CONSTRAINT "onboarding_events_network" CHECK ("onboarding_events"."network" IN ('dev', 'testnet', 'mainnet'))
);
--> statement-breakpoint
ALTER TABLE "onboarding" ADD CONSTRAINT "onboarding_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "onboarding_events" ADD CONSTRAINT "onboarding_events_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "onboarding_events_once" ON "onboarding_events" USING btree ("user_id","step","outcome") WHERE "onboarding_events"."outcome" <> 'failed';--> statement-breakpoint
CREATE INDEX "onboarding_events_step_idx" ON "onboarding_events" USING btree ("step","outcome");