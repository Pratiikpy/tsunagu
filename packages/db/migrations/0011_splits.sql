ALTER TABLE "split_payouts" ADD COLUMN "basis_points" integer NOT NULL;--> statement-breakpoint
ALTER TABLE "split_payouts" ADD COLUMN "payment_request_id" uuid;--> statement-breakpoint
ALTER TABLE "split_payouts" ADD CONSTRAINT "split_payouts_payment_request_id_payment_requests_id_fk" FOREIGN KEY ("payment_request_id") REFERENCES "public"."payment_requests"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "split_payouts_source_recipient_key" ON "split_payouts" USING btree ("source_request_id","recipient_user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "split_rules_block_key" ON "split_rules" USING btree ("block_id");