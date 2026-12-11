/**
 * What the worker keeps between runs (ADR-201). One row per key; each job reads and writes its own.
 * Kept apart from the product tables: losing a row only makes a job look further back once.
 */
import { pgTable, text, timestamp } from "drizzle-orm/pg-core";

export const workerState = pgTable("worker_state", {
  key: text("key").primaryKey(),
  /** A moment the job has fully handled everything up to (a watermark). */
  at: timestamp("at", { withTimezone: true }).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
});
