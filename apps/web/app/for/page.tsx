import type { Metadata } from "next";
import { UsesArt } from "../_landing/art/heroes";
import { SitePage, SiteSection } from "../_landing/SiteChrome";
import { UseLinks } from "./uses";

export const metadata: Metadata = {
  title: "Ways to use Tsunagu",
  description: "Selling, group orders and goals, paid questions and commissions, tips and memberships, and settling up with friends: what each one does on Tsunagu.",
};

export default function Uses() {
  return (
    <SitePage current="/for" kicker="Ways to use it" tate="いろいろ" art={<UsesArt />} title="One page, many ways to get paid"
      lede="Every block on your page takes payment its own way. Pick the one that fits what you do, or mix them on one link.">
      <SiteSection id="uses" title="Pick what you do">
        <UseLinks />
      </SiteSection>
    </SitePage>
  );
}
