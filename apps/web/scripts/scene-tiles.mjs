/**
 * Splits each 390 px scene illustration whose background is one pattern into that pattern's tile
 * (public/art/tiles/<scene>.svg) and the scene without its background (public/art/fg/<scene>.svg).
 * On a wide creator screen the band repeats the tile edge to edge and the characters sit on top at
 * their drawn size, so there is no seam where the drawing ends and nothing is blown up (visual
 * audit, 10 Dec, P1 #2). It also writes the list of split scenes for the app (app/_ui/sceneTiles.ts).
 * Run after adding or changing a scene: node scripts/scene-tiles.mjs
 */
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ART = fileURLToPath(new URL("../public/art/", import.meta.url));
const OUT = join(ART, "tiles");
const FG = join(ART, "fg");
const LIST = fileURLToPath(new URL("../app/_ui/sceneTiles.ts", import.meta.url));
mkdirSync(OUT, { recursive: true });
mkdirSync(FG, { recursive: true });

const split = [];
for (const file of readdirSync(ART).filter((f) => f.endsWith(".svg")).sort()) {
  const svg = readFileSync(join(ART, file), "utf8");
  // The scene's background: a rect from its origin, as wide as the scene, filled with a pattern.
  // A pattern layer drawn as rows of one seigaiha shell (`<use>` every 32 px, rows 8 px apart,
  // alternate rows offset by half a shell): the tile is one 32 × 16 repeat of those rows.
  const shell = /<g id="([\w-]+-sg)">([\s\S]*?)<\/g><\/defs>/.exec(svg);
  if (shell && svg.includes(`<use href="#${shell[1]}" x="32" y="-8"/>`)) {
    const rows = [[-8, [0, 32]], [0, [-16, 16, 48]], [8, [0, 32]], [16, [-16, 16, 48]], [24, [0, 32]]];
    const uses = rows.flatMap(([y, xs]) => xs.map((x) => `<use href="#s" x="${x}" y="${y}"/>`)).join("");
    writeFileSync(join(OUT, file), `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="16" viewBox="0 0 32 16"><defs><g id="s">${shell[2]}</g></defs>${uses}</svg>\n`);
    split.push([file, "layer"]);
    continue;
  }
  const fill = /<rect width="390" height="\d+" fill="url\(#([\w-]+)\)"\/>/.exec(svg);
  if (!fill) continue;
  const pattern = new RegExp(`<pattern id="${fill[1]}" width="(\\d+)" height="(\\d+)" patternUnits="userSpaceOnUse">([\\s\\S]*?)</pattern>`).exec(svg);
  if (!pattern) continue;
  const [, w, h, body] = pattern;
  writeFileSync(join(OUT, file), `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>\n`);
  writeFileSync(join(FG, file), svg.replace(fill[0], ""));
  split.push([file, "scene"]);
}
const rows = split.map(([f, kind]) => `  ["${f}", "${kind}"],`).join("\n");
writeFileSync(LIST, `// Written by scripts/scene-tiles.mjs: scenes split into a pattern tile (art/tiles) and the drawing on top (art/fg).\n// "layer": a pattern-only board, nothing drawn on top; "scene": a drawing over one pattern.
export const SCENE_TILES: ReadonlyMap<string, "layer" | "scene"> = new Map([\n${rows}\n]);\n`);
process.stdout.write(`${split.length} scenes split into public/art/tiles and public/art/fg\n`);
