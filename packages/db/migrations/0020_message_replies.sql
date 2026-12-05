ALTER TABLE "messages" ADD COLUMN "reply" text;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "replied_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_reply_length" CHECK ("messages"."reply" IS NULL OR char_length("messages"."reply") BETWEEN 1 AND 280);