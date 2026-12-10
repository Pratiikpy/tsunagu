import type { CSSProperties } from "react";
import { SCENE_TILES } from "./sceneTiles";

/**
 * A scene drawn 390 px wide, split for wide screens (scripts/scene-tiles.mjs): the pattern tile the
 * band behind it repeats, and the drawing without its own background. Null when the scene has no
 * single repeating background.
 */
export function sceneSplit(art: string): { tile: string; fg: string | null } | null {
  const file = art.slice(art.lastIndexOf("/") + 1);
  const kind = SCENE_TILES.get(file);
  if (!kind) return null;
  // Pattern-only layers (the seigaiha "-1" boards) have a tile and nothing to draw on top.
  return { tile: `/art/tiles/${file}`, fg: kind === "scene" ? `/art/fg/${file}` : null };
}

/** The band's pattern as a CSS variable, for the creator shell's wide header (globals: .scene-band). */
export function tileVar(art: string): CSSProperties | undefined {
  const s = sceneSplit(art);
  return s ? ({ "--tile": `url(${s.tile})` } as CSSProperties) : undefined;
}

/**
 * The scene's drawing: the whole board on a phone; on a wide creator screen (≥900 px) the drawing
 * without its background, so the band's own pattern shows through with no seam.
 */
export function SceneImg({ art, className, width, height }: { art: string; className?: string; width?: number; height?: number }) {
  const fg = sceneSplit(art)?.fg;
  return (
    <picture className="scene-picture">
      {fg && <source media="(min-width: 900px)" srcSet={fg} />}
      <img src={art} alt="" className={className} width={width} height={height} />
    </picture>
  );
}
