"use client";

/**
 * Shown when a page fails to load on the server, for example while the database is unreachable.
 * Replaces Next's default "This page couldn't load" with a plain sentence and a way forward
 * (QA area G). Nothing about money changes when a page fails to render.
 */
import { useEffect } from "react";

export default function PageError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    // eslint-disable-next-line no-console -- the only trace of a failed render in the visitor's browser; support asks for it
    console.error("page_error", error.digest ?? error.message);
  }, [error]);
  return (
    <main className="page" style={{ maxWidth: 520, margin: "0 auto", padding: "48px 16px" }}>
      <h1 className="display">Tsunagu can&apos;t load this page right now</h1>
      <p>Something on our side isn&apos;t answering. Nothing was taken or changed. Please try again in a minute.</p>
      <div style={{ display: "flex", gap: 12, marginTop: 16 }}>
        <button type="button" className="btn" onClick={() => reset()}>Try again</button>
        <a className="btn ghost" href="/">Go to the start</a>
      </div>
    </main>
  );
}
