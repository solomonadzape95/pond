import type { Metadata } from "next";
import { LandingView } from "@/components/landing-view";
import { DEFAULT_APP_NAME } from "@/lib/app-name";

export const metadata: Metadata = {
  title: `${DEFAULT_APP_NAME} — design preview`,
  description: "Visual preview of the private pond welcome screen.",
  robots: { index: false, follow: false },
};

export default function WelcomePage() {
  return <LandingView mode="preview" />;
}
