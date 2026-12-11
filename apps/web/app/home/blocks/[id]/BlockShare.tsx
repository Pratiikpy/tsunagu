"use client";

import { createContext, useContext, type ReactNode } from "react";
import { ShareTools } from "../../../_ui/ShareTools";

/** A live block's own pay link and embed card (ADR-173), handed to whichever editor shows it. */
export interface BlockShareLinks { url: string; embedUrl: string; title: string; heading: string; hint: string }

const BlockShareContext = createContext<{ links: BlockShareLinks | null; extra: ReactNode } | null>(null);

/** `extra`: a block's own tools shown under its editor (a club's posts and members, ADR-175). */
export function BlockShareProvider({ links, extra = null, children }: { links: BlockShareLinks | null; extra?: ReactNode; children: ReactNode }) {
  return <BlockShareContext.Provider value={{ links, extra }}>{children}</BlockShareContext.Provider>;
}

/** The block's link, QR code and embed code, when it is live; nothing for a draft or hidden block. */
export function BlockShareTools() {
  const ctx = useContext(BlockShareContext);
  const links = ctx?.links;
  return (
    <>
      {ctx?.extra}
      {links && <ShareTools url={links.url} embedUrl={links.embedUrl} title={links.title} heading={links.heading} hint={links.hint} />}
    </>
  );
}
