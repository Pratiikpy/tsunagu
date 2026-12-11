-- A fan may send a treat without their name on the creator's public wall (F-16, ADR-176).
ALTER TABLE "payment_requests" ADD COLUMN "payer_anonymous" boolean DEFAULT false NOT NULL;
