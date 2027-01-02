import type { Metadata } from "next";
import { DocsShell } from "@/components/docs/docs-shell";
import "./docs.css";

export const metadata: Metadata = {
  title: {
    default: "Pond Documentation",
    template: "%s — Pond Documentation",
  },
  description:
    "Documentation for Pond — a local-first, private pond for the links you want to keep.",
};

export default function DocsLayout({ children }: { children: React.ReactNode }) {
  return <DocsShell>{children}</DocsShell>;
}
