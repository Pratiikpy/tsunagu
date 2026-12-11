"use client";

import { createContext, useContext, type ReactNode } from "react";
import { ShareTools } from "../../../_ui/ShareTools";

/** A live block's own pay link and embed card (ADR-163), handed to whichever editor shows it. */
export interface BlockShareLinks { url: string; embedUrl: string; title: string; heading: string; hint: string }

const BlockShareContext = createContext<BlockShareLinks | null>(null);

export function BlockShareProvider({ links, children }: { links: BlockShareLinks | null; children: ReactNode }) {
  return <BlockShareContext.Provider value={links}>{children}</BlockShareContext.Provider>;
}

/** The block's link, QR code and embed code, when it is live; nothing for a draft or hidden block. */
export function BlockShareTools() {
  const links = useContext(BlockShareContext);
  if (!links) return null;
  return <ShareTools url={links.url} embedUrl={links.embedUrl} title={links.title} heading={links.heading} hint={links.hint} />;
}
