ALTER TYPE "public"."participant_status" ADD VALUE 'joining' BEFORE 'held';--> statement-breakpoint
ALTER TABLE "campaign_participants" ALTER COLUMN "status" DROP DEFAULT;