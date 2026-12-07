"use client";

import { useRouter, useSearchParams } from "next/navigation";

/** "Showing [December 2026]": which month the money screen totals (board S_DeskMoney). */
export function MonthPicker({ months, selected }: { months: ReadonlyArray<{ value: string; label: string }>; selected: string }) {
  const router = useRouter();
  const params = useSearchParams();
  function handleChange(value: string) {
    const next = new URLSearchParams(params.toString());
    if (value === months.at(-1)?.value) next.delete("month"); else next.set("month", value);
    const q = next.toString();
    router.push(q ? `/money?${q}` : "/money", { scroll: false });
  }
  return (
    <div className="m-picker">
      <label htmlFor="money-month">Showing</label>
      <select id="money-month" value={selected} onChange={(e) => handleChange(e.target.value)} data-testid="money-month">
        {[...months].reverse().map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
      </select>
    </div>
  );
}
