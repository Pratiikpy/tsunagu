"use client";

import { useEffect, useState, type ReactNode } from "react";

/**
 * Motion on the public site can be stopped (WCAG 2.2.2: anything that moves for longer than five
 * seconds). One switch covers every animation on the page, the landing's loop and each hero's
 * gentle motion alike: it sets `data-motion="paused"` on <html> (art.css pauses everything under
 * it) and is remembered in this browser. The button is hidden when the reader asks for less motion,
 * since nothing moves then.
 */
const KEY = "tsunagu-motion";

function readPaused(): boolean {
  try { return window.localStorage.getItem(KEY) === "paused"; } catch { return false; }
}

function usePausedMotion(): [boolean, () => void] {
  const [isPaused, setIsPaused] = useState(false);
  useEffect(() => {
    const p = readPaused();
    setIsPaused(p);
    document.documentElement.dataset.motion = p ? "paused" : "running";
    const sync = () => setIsPaused(document.documentElement.dataset.motion === "paused");
    window.addEventListener("tsunagu-motion", sync);
    return () => window.removeEventListener("tsunagu-motion", sync);
  }, []);
  const toggle = () => {
    const next = document.documentElement.dataset.motion !== "paused";
    document.documentElement.dataset.motion = next ? "paused" : "running";
    try { window.localStorage.setItem(KEY, next ? "paused" : "running"); } catch { /* the switch still works for this page */ }
    window.dispatchEvent(new Event("tsunagu-motion"));
  };
  return [isPaused, toggle];
}

export function MotionButton({ className = "" }: { className?: string }) {
  const [isPaused, toggle] = usePausedMotion();
  return (
    <button type="button" className={`hw-pause press ${className}`} onClick={toggle} aria-pressed={isPaused}>
      <svg aria-hidden="true" width="14" height="14" viewBox="0 0 14 14" className="hw-pause-icon">
        {isPaused ? <path d="M3 1.5l9 5.5-9 5.5z" fill="currentColor" /> : <path d="M2.5 1.5h3v11h-3zM8.5 1.5h3v11h-3z" fill="currentColor" />}
      </svg>
      {isPaused ? "Play" : "Pause"}
      <span className="sr-only"> the animations</span>
    </button>
  );
}

export function MotionFigure({ label, children }: { label: string; children: ReactNode }) {
  const [isPaused] = usePausedMotion();
  return (
    <figure className="hw" data-paused={isPaused ? "true" : "false"} aria-label={label}>
      {children}
      <MotionButton />
    </figure>
  );
}
