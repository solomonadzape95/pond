import type { Metadata } from "next";
import { DocsHome } from "@/components/docs/docs-home";

export const metadata: Metadata = {
  title: { absolute: "Pond Documentation" },
  description:
    "Guides for saving, tagging, searching, syncing, and self-hosting your Pond.",
};

export default function DocsIndexPage() {
  return <DocsHome />;
}
