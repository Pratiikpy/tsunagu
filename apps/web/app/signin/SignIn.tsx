"use client";

import { startAuthentication } from "@simplewebauthn/browser";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { browserTimeZone } from "@/lib/browser-time-zone";
import { Art } from "../Art";
import { friendlyError, PersonError } from "@/lib/person-error";

/** QA area A, finding 10: with no passkey on the device the screen said "You closed the prompt". */
const NO_KEY_HERE = "Sign-in didn't finish: the prompt was closed, or this device has no passkey for Tsunagu. Sign in on the device where you made your key, or on one your passkeys sync to (the same Apple or Google account). New here? Claim a link below.";

export function SignIn({ returnTo = null }: { returnTo?: string | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function signIn() {
    setBusy(true); setError(null);
    try {
      const o = await fetch("/api/auth/login/options", { method: "POST" });
      const optionsJSON = await o.json();
      const response = await startAuthentication({ optionsJSON });
      const v = await fetch("/api/auth/login/verify", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ response, timeZone: browserTimeZone() }) });
      const j = (await v.json().catch(() => ({}))) as { error?: string };
      if (!v.ok) throw new PersonError(j.error ?? "Sign-in failed. Please try again.");
      router.push(returnTo ?? "/home");
    } catch (e) {
      // The browser reports a closed prompt and "no passkey for this site on this device" the same
      // way (NotAllowedError, by WebAuthn's design), so the sentence covers both and says what to do.
      setError(e instanceof Error && e.name === "NotAllowedError" ? NO_KEY_HERE : friendlyError(e, "Sign-in didn't finish. Please try again."));
      setBusy(false);
    }
  }

  return (
    <div className="phone signin-page">
      <header className="scene">
        <img src="/art/key-header.svg" alt="" />
        <div className="top-left"><Link href="/" aria-label="つなぐ, Tsunagu home" className="home-pill press"><span lang="ja">つなぐ</span></Link></div>
        <span className="scene-tate" lang="ja" aria-hidden="true">おかえり</span>
      </header>
      <main className="body">
        <h1 className="title">Welcome back</h1>
        <p className="lead">Use the same face, fingerprint or screen lock you made your key with.</p>
        {error && <div className="alert" role="alert">{error}</div>}
        <button type="button" className="btn" onClick={signIn} disabled={busy}><Art name="keyButton" />{busy ? "Checking your passkey…" : "Sign in with my passkey"}</button>
        <Link href={returnTo ? `/start?next=${encodeURIComponent(returnTo)}` : "/start"} className="btn second">{returnTo ? "New here? Get started" : "Claim a new link"}</Link>
      </main>
    </div>
  );
}
