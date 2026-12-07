DROP TABLE "devices" CASCADE;--> statement-breakpoint
DROP TABLE "pocket_channels" CASCADE;--> statement-breakpoint
ALTER TABLE "users" DROP COLUMN "avatar_url";--> statement-breakpoint
ALTER TABLE "users" DROP COLUMN "display_currency";--> statement-breakpoint
ALTER TABLE "users" DROP COLUMN "locale";