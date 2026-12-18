"use client";

import { useEffect, useRef, useState } from "react";

/**
 * One recorded clip. It plays by itself, muted and looping, unless the visitor asks for reduced
 * motion; then it waits for a tap and shows the browser's own controls. A tap pauses or plays it.
 */
export function ProofClip({ src, poster, label }: { src: string; poster: string; label: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [still, setStill] = useState(false);
  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    setStill(reduced);
    if (!reduced) void ref.current?.play().catch(() => setStill(true));
  }, []);
  return (
    <video ref={ref} className="proof-video" src={src} poster={poster} muted loop playsInline preload="metadata"
      controls={still} aria-label={label}
      onClick={(e) => { const v = e.currentTarget; if (v.paused) void v.play(); else v.pause(); }} />
  );
}
