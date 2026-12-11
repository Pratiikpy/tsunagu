CREATE TABLE "hub_contributions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"pocket_id" uuid,
	"token" text NOT NULL,
	"temporary_channel_id" text NOT NULL,
	"amount" numeric(39, 0) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hub_contributions_amount_positive" CHECK ("hub_contributions"."amount" > 0),
	CONSTRAINT "hub_contributions_token" CHECK ("hub_contributions"."token" IN ('rusd', 'wbtc'))
);
--> statement-breakpoint
ALTER TABLE "hub_contributions" ADD CONSTRAINT "hub_contributions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hub_contributions" ADD CONSTRAINT "hub_contributions_pocket_id_pockets_id_fk" FOREIGN KEY ("pocket_id") REFERENCES "public"."pockets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "hub_contributions_channel_key" ON "hub_contributions" USING btree ("temporary_channel_id");--> statement-breakpoint
CREATE INDEX "hub_contributions_user_idx" ON "hub_contributions" USING btree ("user_id","token","created_at");--> statement-breakpoint
CREATE INDEX "hub_contributions_created_idx" ON "hub_contributions" USING btree ("created_at");