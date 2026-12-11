import { describe, expect, test } from "vitest";
import { concurrentIndexStatements } from "../src/concurrent-indexes.js";

describe("concurrentIndexStatements (audit 05, P3-10)", () => {
  test("keeps only index builds, each concurrent and only if missing", () => {
    const sql = [
      'ALTER TABLE "payment_requests" ADD COLUMN "next_check_at" timestamp with time zone;',
      'CREATE INDEX "payment_requests_open_next_check_idx" ON "payment_requests" USING btree ("next_check_at") WHERE "payment_requests"."status" IN (\'open\', \'waiting\', \'held\');',
      'CREATE UNIQUE INDEX IF NOT EXISTS "keepsakes_live_proxy_key" ON "keepsakes" ("proxy_out_point");',
    ].join("--> statement-breakpoint\n");
    expect(concurrentIndexStatements(sql)).toEqual([
      'CREATE INDEX CONCURRENTLY IF NOT EXISTS "payment_requests_open_next_check_idx" ON "payment_requests" USING btree ("next_check_at") WHERE "payment_requests"."status" IN (\'open\', \'waiting\', \'held\')',
      'CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS "keepsakes_live_proxy_key" ON "keepsakes" ("proxy_out_point")',
    ]);
  });
  test("a migration with no index builds gives nothing to run", () => {
    expect(concurrentIndexStatements('ALTER TABLE "messages" DROP COLUMN "shown_at";')).toEqual([]);
  });
});
