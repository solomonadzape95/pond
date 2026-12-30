import type { MetadataRoute } from "next";
import { DEFAULT_APP_NAME } from "@/lib/app-name";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: DEFAULT_APP_NAME,
    short_name: DEFAULT_APP_NAME,
    description:
      "A quiet, private pond for the drops you want to keep. Save once, tag automatically, and find it again by meaning.",
    start_url: "/",
    display: "standalone",
    background_color: "#08090a",
    theme_color: "#08090a",
    icons: [
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any",
      },
    ],
    share_target: {
      action: "/",
      method: "GET",
      params: {
        title: "share_title",
        text: "share_text",
        url: "share_url",
      },
    },
  };
}
