-- Never read (completeness audit F-16): a note's "shown" time and a campaign block's copy of its unit
-- price (campaigns.unit_price_minor is the one every reader uses).
ALTER TABLE "messages" DROP COLUMN "shown_at";--> statement-breakpoint
ALTER TABLE "blocks" DROP COLUMN "price_minor";
