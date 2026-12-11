import { iconPng } from "@/lib/icon-art";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

/** The Apple touch icon: iOS rounds the corners itself, so the tile is square (ADR-177). */
export default function AppleIcon() {
  return iconPng(180, { rounded: false });
}
