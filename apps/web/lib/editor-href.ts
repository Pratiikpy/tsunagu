/** The width from which Home is the page builder (globals and builder.css: 1100 px). */
export const BUILDER_MEDIA = "(min-width: 1100px)";

/**
 * Where a block is edited, in the browser: in the page builder beside the live preview when the
 * screen is wide enough for it, else on the block's own editor page.
 */
export function editorHref(id: string): string {
  const desk = typeof window !== "undefined" && window.matchMedia(BUILDER_MEDIA).matches;
  return desk ? `/home?block=${encodeURIComponent(id)}` : `/home/blocks/${encodeURIComponent(id)}`;
}
