import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { findCreator } from "../../[handle]/data";
import { Overlay } from "./Overlay";

type Props = { params: Promise<{ handle: string }>; searchParams: Promise<{ test?: string }> };

export const metadata: Metadata = { title: "Stream overlay", robots: { index: false } };

/**
 * A stream overlay (OBS or Streamlabs browser source): each new treat with a public note pops up as
 * a sticker card. The background is transparent. `?test=1` shows a sample card, for setting it up.
 */
export default async function OverlayPage({ params, searchParams }: Props) {
  const c = await findCreator((await params).handle);
  if (!c) notFound();
  return <Overlay handle={c.handle} name={c.name} test={(await searchParams).test === "1"} />;
}
