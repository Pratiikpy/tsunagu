import type { MetadataRoute } from "next";

/** Lets Tsunagu be added to a phone's home screen (needed for notifications on iPhone). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Tsunagu",
    short_name: "Tsunagu",
    description: "One link. Every way to get paid. Straight to you.",
    start_url: "/home",
    display: "standalone",
    background_color: "#FBF6EE",
    theme_color: "#F4B6C2",
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" }],
  };
}
