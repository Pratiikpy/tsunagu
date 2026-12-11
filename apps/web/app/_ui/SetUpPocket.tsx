import Link from "next/link";
import { NO_POCKET, setUpPocketHref } from "@/lib/no-pocket";

/**
 * The way to a pocket from a pay sheet (F-3, ADR-171): the guide, then straight back to `back` with
 * what was typed kept by the sheet's draft. `asButton` is the sheet's main action when the signed-in
 * fan has no pocket yet; otherwise it sits in the alert after a payment found none on this device.
 */
export function SetUpPocket({ back, label, asButton = false }: { back: string; label: string; asButton?: boolean }) {
  if (asButton) {
    return (
      <>
        <Link href={setUpPocketHref(back)} className="btn" data-testid="set-up-pocket">{label}</Link>
        <p className="hint" style={{ marginTop: -2 }}>About a minute: your pocket opens, then you come straight back here with everything you typed.</p>
      </>
    );
  }
  return (
    <div className="alert" role="alert" data-testid="needs-pocket">
      {NO_POCKET} <Link href={setUpPocketHref(back)}>{label}</Link>
    </div>
  );
}
