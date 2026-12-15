import type { ReactNode } from "react";
import { CreatorFrame } from "../_ui/CreatorFrame";
import "../home/creator.css";

export default function Layout({ children }: { children: ReactNode }) {
  return <CreatorFrame>{children}</CreatorFrame>;
}
