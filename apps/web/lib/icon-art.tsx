import { ImageResponse } from "next/og";

/**
 * The app icon (app/icon.svg) as a raster for places that need one: the Apple touch icon and the
 * favicon.ico (ADR-177). The same two linked rings on the sakura tile, drawn with boxes Satori can
 * render.
 */
export function iconPng(size: number, opts: { rounded: boolean }): ImageResponse {
  const u = size / 64;
  const ring = (left: number, color: string) => (
    <div style={{ position: "absolute", left: left * u, top: 20 * u, width: 22 * u, height: 22 * u, borderRadius: 999, border: `${5 * u}px solid ${color}`, display: "flex" }} />
  );
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", position: "relative", background: opts.rounded ? "transparent" : "#F4B6C2" }}>
        <div style={{ position: "absolute", left: 0, top: 0, width: size, height: size, borderRadius: opts.rounded ? 16 * u : 0, background: "#F4B6C2", border: opts.rounded ? `${3 * u}px solid #2E2430` : "none", display: "flex" }} />
        {ring(13, "#2E2430")}
        {ring(29, "#D9434E")}
      </div>
    ),
    { width: size, height: size },
  );
}
