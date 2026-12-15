"use client";

import { validateHandle } from "@tsunagu/core";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Svg } from "./_ui/Svg";

/** The parts of the not-found page that depend on the address that was asked for. */
export function NotFoundBody({ searchIcon }: { searchIcon: string }) {
  const router = useRouter();
  const path = usePathname();
  const first = (path.split("/")[1] ?? "").toLowerCase();
  // Only a creator address (tsunagu/<name>) can be claimed; receipts and app pages cannot.
  const asked = validateHandle(first).ok && path.split("/").length === 2 ? first : null;
  const [query, setQuery] = useState(asked ?? "");
  const [free, setFree] = useState(false);

  useEffect(() => {
    if (!asked) return;
    let live = true;
    fetch(`/api/handles?h=${encodeURIComponent(asked)}`).then((r) => r.json())
      .then((j: { available?: boolean }) => { if (live) setFree(j.available === true); }, () => undefined);
    return () => { live = false; };
  }, [asked]);

  function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    const q = query.trim().toLowerCase().replace(/^tsunagu\//, "");
    if (q) router.push(`/${encodeURIComponent(q)}`);
  }

  return (
    <>
      <h1 className="display" style={{ margin: 0, fontSize: 22, lineHeight: 1.3, overflowWrap: "anywhere" }}>
        {asked ? `There's no page at mytsunagu.online/${asked}` : "This page doesn't exist"}
      </h1>
      <p className="sub" style={{ margin: 0, fontSize: 13.5 }}>Check the spelling, or ask the person for their link again. It may have changed.</p>
      <form role="search" onSubmit={handleSearch} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <label htmlFor="nf-q" style={{ fontSize: 13, fontWeight: 900, paddingLeft: 4 }}>Find a creator</label>
        <div style={{ display: "flex", gap: 8 }}>
          <input id="nf-q" type="search" className="nf-input" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="their name" autoCapitalize="none" spellCheck={false} />
          <button type="submit" aria-label="Search" className="nf-go press"><Svg svg={searchIcon} /></button>
        </div>
      </form>
      {asked && free && (
        <div className="claim-card" data-testid="nf-claim">
          <strong>This name is free</strong>
          <span className="sub">mytsunagu.online/{asked} could be your page, live in a minute.</span>
          <Link href={`/start?h=${encodeURIComponent(asked)}`} className="btn" style={{ height: 52, fontSize: 16 }}>Claim mytsunagu.online/{asked}</Link>
        </div>
      )}
      <div style={{ flexGrow: 1 }} />
      <Link href="/" className="btn second plain">Go to Tsunagu home</Link>
    </>
  );
}
