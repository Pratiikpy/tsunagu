"use client";

/** The last-resort error screen, when even the page frame cannot load (see app/error.tsx). */
export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ fontFamily: "system-ui, sans-serif", background: "#fdf8f0", color: "#2b2433", margin: 0 }}>
        <main style={{ maxWidth: 520, margin: "0 auto", padding: "48px 16px" }}>
          <h1>Tsunagu can&apos;t load right now</h1>
          <p>Something on our side isn&apos;t answering. Nothing was taken or changed. Please try again in a minute.</p>
          <button type="button" onClick={() => reset()} style={{ padding: "10px 18px", borderRadius: 999, border: "2px solid #2b2433", background: "#fff", fontWeight: 700 }}>Try again</button>
        </main>
      </body>
    </html>
  );
}
