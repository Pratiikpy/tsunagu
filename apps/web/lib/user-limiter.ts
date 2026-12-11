/**
 * A fixed-window count per key: at most `perWindow` units in each `windowMs`. Pure, so it is tested
 * directly (test/user-limiter.test.ts); lib/user-limit.ts holds the server's instances.
 */
export function createUserLimiter(perWindow: number, windowMs: number) {
  const windows = new Map<string, { start: number; used: number }>();
  return {
    /** Take `n` units for `key` at `now`; false (and nothing taken) when the window has no room. */
    take(key: string, n: number, now: number): boolean {
      let w = windows.get(key);
      if (!w || now - w.start >= windowMs) {
        w = { start: now, used: 0 };
        windows.set(key, w);
        if (windows.size > 50_000) for (const [k, v] of windows) if (now - v.start >= windowMs) windows.delete(k);
      }
      if (w.used + n > perWindow) return false;
      w.used += n;
      return true;
    },
  };
}
