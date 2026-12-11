/**
 * Share one run of an expensive task between everyone who asks for it at about the same time.
 *
 * Per key: while a run is in flight, callers join it instead of starting another; after it ends,
 * callers within `cooldownMs` reuse its result without starting one. A caller never waits longer
 * than `waitMs`: past that it gets `{ settled: false }` and the run carries on for the next caller.
 * Counts live in this process only (one web process per deployment, docs/SECURITY.md §4).
 */

export type Coalesced<T> =
  | { readonly settled: true; readonly value: T; readonly shared: boolean }
  | { readonly settled: true; readonly error: unknown; readonly shared: boolean }
  | { readonly settled: false };

interface Entry<T> {
  promise: Promise<T>;
  done: boolean;
  finishedAt: number;
  outcome?: { ok: true; value: T } | { ok: false; error: unknown };
}

export interface CoalescerOptions {
  readonly cooldownMs: number;
  /** The longest a caller waits; `Infinity` to always wait. */
  readonly waitMs: number;
  /** Keys kept at most (oldest finished ones are dropped first). */
  readonly maxKeys?: number;
  readonly now?: () => number;
}

export interface Coalescer<T> {
  run(key: string, task: () => Promise<T>): Promise<Coalesced<T>>;
  readonly size: number;
}

export function createCoalescer<T>(options: CoalescerOptions): Coalescer<T> {
  const now = options.now ?? Date.now;
  const maxKeys = options.maxKeys ?? 10_000;
  const entries = new Map<string, Entry<T>>();

  function evict(): void {
    if (entries.size <= maxKeys) return;
    const t = now();
    for (const [k, e] of entries) {
      if (e.done && t - e.finishedAt >= options.cooldownMs) entries.delete(k);
      if (entries.size <= maxKeys) return;
    }
    for (const [k, e] of entries) {
      if (e.done) entries.delete(k);
      if (entries.size <= maxKeys) return;
    }
  }

  function start(key: string, task: () => Promise<T>): Entry<T> {
    const entry: Entry<T> = { promise: Promise.resolve() as Promise<T>, done: false, finishedAt: 0 };
    entry.promise = (async () => task())();
    entry.promise.then(
      (value) => { entry.outcome = { ok: true, value }; },
      (error: unknown) => { entry.outcome = { ok: false, error }; },
    ).finally(() => { entry.done = true; entry.finishedAt = now(); });
    entries.set(key, entry);
    evict();
    return entry;
  }

  function result(entry: Entry<T>, shared: boolean): Coalesced<T> {
    const o = entry.outcome;
    if (!o) return { settled: false };
    return o.ok ? { settled: true, value: o.value, shared } : { settled: true, error: o.error, shared };
  }

  return {
    get size() { return entries.size; },
    async run(key, task) {
      const existing = entries.get(key);
      const fresh = existing && (!existing.done || now() - existing.finishedAt < options.cooldownMs);
      const entry = fresh ? existing : start(key, task);
      const shared = Boolean(fresh);
      if (entry.done) return result(entry, shared);
      if (options.waitMs === Infinity) {
        await entry.promise.then(() => undefined, () => undefined);
        await Promise.resolve();
        return result(entry, shared);
      }
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timedOut = new Promise<"timeout">((r) => { timer = setTimeout(() => r("timeout"), options.waitMs); });
      const outcome = await Promise.race([entry.promise.then(() => "done" as const, () => "done" as const), timedOut]);
      clearTimeout(timer);
      if (outcome === "timeout") return { settled: false };
      await Promise.resolve();
      return result(entry, shared);
    },
  };
}
