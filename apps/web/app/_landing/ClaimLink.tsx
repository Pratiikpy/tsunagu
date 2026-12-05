"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

/** "Claim your link": the name goes to the sign-up flow, which checks it and asks for a passkey. */
export function ClaimLink({ id }: { id: string }) {
  const router = useRouter();
  const [handle, setHandle] = useState("");
  const clean = handle.trim().toLowerCase().replace(/^tsunagu\//, "");
  const ok = /^[a-z0-9_]{3,30}$/.test(clean);
  return (
    <form className="ld-claim" onSubmit={(e) => { e.preventDefault(); router.push(ok ? `/start?h=${encodeURIComponent(clean)}` : "/start"); }}>
      <label htmlFor={id} className="ld-claim-label">Claim your link</label>
      <div className="ld-claim-row">
        <span className="ld-claim-prefix" aria-hidden="true">tsunagu/</span>
        <input id={id} value={handle} onChange={(e) => setHandle(e.target.value)} placeholder="yourname" autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={30} aria-describedby={`${id}-hint`} />
        <button type="submit" className="btn ld-claim-btn">Claim it</button>
      </div>
      <span id={`${id}-hint`} className="ld-claim-hint">{handle && !ok ? "3 to 30 letters, numbers or _" : "Free to claim. Setting up takes a passkey and one top-up."}</span>
    </form>
  );
}
