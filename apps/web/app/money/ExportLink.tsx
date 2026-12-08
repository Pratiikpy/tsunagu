"use client";

import { useEffect, useState, type ReactNode } from "react";
import { viewerCurrency } from "../_ui/LocalPrice";

const CURRENCIES = new Set(["usd", "eur", "gbp", "jpy", "krw", "php", "idr", "thb", "vnd", "myr", "sgd", "inr"]);

/**
 * Download every payment as a CSV, with the "worth when paid" column in the money this viewer
 * chose under "Show amounts in" (QA area F, E6). A plain link (prefetching a CSV would waste a
 * query); before the browser knows the viewer's currency it downloads in dollars.
 */
export function ExportLink({ className, testId, children }: { className: string; testId?: string; children: ReactNode }) {
  const [href, setHref] = useState("/api/money/export");
  useEffect(() => {
    const update = () => {
      const c = viewerCurrency();
      setHref(CURRENCIES.has(c) ? `/api/money/export?currency=${c}` : "/api/money/export");
    };
    update();
    window.addEventListener("tsunagu-currency", update);
    return () => window.removeEventListener("tsunagu-currency", update);
  }, []);
  return <a href={href} download className={className} data-testid={testId}>{children}</a>;
}
