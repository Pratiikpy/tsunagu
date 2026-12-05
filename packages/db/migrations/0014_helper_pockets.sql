ALTER TABLE "hash_pool" ADD COLUMN "pocket_id" uuid;--> statement-breakpoint
ALTER TABLE "payment_requests" ADD COLUMN "payee_pocket_id" uuid;--> statement-breakpoint
ALTER TABLE "hash_pool" ADD CONSTRAINT "hash_pool_pocket_id_pockets_id_fk" FOREIGN KEY ("pocket_id") REFERENCES "public"."pockets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_requests" ADD CONSTRAINT "payment_requests_payee_pocket_id_pockets_id_fk" FOREIGN KEY ("payee_pocket_id") REFERENCES "public"."pockets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "pockets_user_role_active_key" ON "pockets" USING btree ("user_id","role") WHERE "pockets"."status" = 'active';