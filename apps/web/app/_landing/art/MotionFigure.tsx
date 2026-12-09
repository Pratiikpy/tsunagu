"use client";

import { useState, type ReactNode } from "react";

/**
 * A looping picture with a pause button (WCAG 2.2.2: motion that runs longer than five seconds can
 * be stopped). The button is hidden when the reader asks for less motion, since nothing moves then.
 */
export function MotionFigure({ label, children }: { label: string; children: ReactNode }) {
  const [isPaused, setIsPaused] = useState(false);
  return (
    <figure className="hw" data-paused={isPaused ? "true" : "false"} aria-label={label}>
      {children}
      <button type="button" className="hw-pause press" onClick={() => setIsPaused((p) => !p)}>
        <svg aria-hidden="true" width="14" height="14" viewBox="0 0 14 14" className="hw-pause-icon">
          {isPaused ? <path d="M3 1.5l9 5.5-9 5.5z" fill="currentColor" /> : <path d="M2.5 1.5h3v11h-3zM8.5 1.5h3v11h-3z" fill="currentColor" />}
        </svg>
        {isPaused ? "Play" : "Pause"}
        <span className="sr-only"> the animation</span>
      </button>
    </figure>
  );
}
