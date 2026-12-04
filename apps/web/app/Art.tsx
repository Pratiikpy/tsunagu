import { art, type ArtName } from "@/lib/art";

/** Inline icon from the design canvas. The markup is static, never user data. */
export function Art({ name }: { name: ArtName }) {
  return <span style={{ display: "inline-flex", lineHeight: 0 }} dangerouslySetInnerHTML={{ __html: art[name] }} />;
}
