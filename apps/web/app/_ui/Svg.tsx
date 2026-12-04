/**
 * Static design-canvas markup (icons, illustrations). Never pass user data in `svg`:
 * the markup is injected as-is.
 */
export function Svg({ svg, label }: { svg: string; label?: string }) {
  return (
    <span role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}
      style={{ display: "inline-flex", lineHeight: 0 }} dangerouslySetInnerHTML={{ __html: svg }} />
  );
}

/** The board's mochi-bunny avatar with its fixed label removed, so the caller labels it. */
export function plainArt(svg: string): string {
  return svg.replace(/role="img" aria-label="[^"]*"/, 'aria-hidden="true"');
}

/** A full-screen pattern from a board (fixed 390×844) made to tile across any screen size. */
export function fillPattern(svg: string): string {
  return svg
    .replace(/ width="390" height="844" viewBox="0 0 390 844"/, ' width="100%" height="100%"')
    .replace(/<rect width="390" height="844"/, '<rect width="100%" height="100%"');
}
