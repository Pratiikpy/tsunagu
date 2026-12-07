"use client";

import { useEffect, useState } from "react";
import { LocalTime } from "../../_ui/LocalTime";

const MINUTE = 60_000;

/** Days, hours and minutes left until a request's deadline (F_AskHeld), ticking each minute. */
export function Countdown({ deadline, who, verb }: { deadline: string; who: string; verb: string }) {
  const end = Date.parse(deadline);
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), MINUTE);
    return () => clearInterval(t);
  }, []);
  const left = now === null ? null : Math.max(0, end - now);
  const parts: Array<[number | null, string]> = [
    [left === null ? null : Math.floor(left / 86_400_000), "days"],
    [left === null ? null : Math.floor(left / 3_600_000) % 24, "hours"],
    [left === null ? null : Math.floor(left / MINUTE) % 60, "minutes"],
  ];
  return (
    <div className="card countdown" role="timer" aria-label="Time left">
      <div className="countdown-cells">
        {parts.map(([n, unit]) => <div key={unit}><strong className="display">{n ?? "–"}</strong><span>{unit}</span></div>)}
      </div>
      <span className="countdown-by">{who} {verb} by <LocalTime iso={deadline} /></span>
    </div>
  );
}
