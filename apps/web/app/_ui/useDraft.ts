"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const PREFIX = "tsunagu-draft:";

/**
 * What a fan has typed on a pay sheet (amount, note, quantity…), kept in this tab while they sign up
 * or set up a pocket and come back (ADR-171). Session storage only: it never leaves the browser and
 * ends with the tab. Read after the first render so the server's HTML and the browser's agree.
 * Storage can be blocked (private mode, site data off): the sheet then works without it.
 */
export function useDraft<T extends Record<string, string>>(key: string, initial: T): [T, (patch: Partial<T>) => void, () => void] {
  const [draft, setDraft] = useState<T>(initial);
  const restored = useRef(false);
  const storeKey = PREFIX + key;

  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(storeKey);
      if (raw) {
        const saved = JSON.parse(raw) as Partial<Record<string, unknown>>;
        const clean: Partial<T> = {};
        for (const k of Object.keys(initial)) if (typeof saved[k] === "string") (clean as Record<string, string>)[k] = saved[k] as string;
        setDraft((d) => ({ ...d, ...clean }));
      }
    } catch { /* storage blocked: start empty */ }
    restored.current = true;
    // Only on mount, for this key (`initial` is read for its keys only): later edits are this component's own.
  }, [storeKey]);

  const update = useCallback((patch: Partial<T>) => {
    setDraft((d) => {
      const next = { ...d, ...patch };
      try { sessionStorage.setItem(storeKey, JSON.stringify(next)); } catch { /* not kept: still works on this page */ }
      return next;
    });
  }, [storeKey]);

  const clear = useCallback(() => {
    try { sessionStorage.removeItem(storeKey); } catch { /* nothing to clear */ }
  }, [storeKey]);

  return [draft, update, clear];
}
