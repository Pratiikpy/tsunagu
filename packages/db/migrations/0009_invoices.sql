ALTER TABLE "invoices" ALTER COLUMN "due_at" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "number" integer NOT NULL;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "slug" text NOT NULL;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "title" text NOT NULL;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "note" text;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "total" numeric(39, 0) NOT NULL;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "payer_user_id" uuid;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "paid_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_payer_user_id_users_id_fk" FOREIGN KEY ("payer_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "invoices_slug_key" ON "invoices" USING btree ("slug");--> statement-breakpoint
CREATE UNIQUE INDEX "invoices_issuer_number_key" ON "invoices" USING btree ("issuer_user_id","number");--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_status" CHECK ("invoices"."status" IN ('open', 'paid', 'void'));