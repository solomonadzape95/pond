import type { Metadata } from "next";
import localFont from "next/font/local";
import { ThemeBoot } from "@/components/theme-boot";
import { DEFAULT_APP_NAME } from "@/lib/app-name";
import "./globals.css";
import "./wall.css";
import "./landing.css";

const sans = localFont({
  src: [
    { path: "../fonts/instrument-sans-400.woff2", weight: "400", style: "normal" },
    { path: "../fonts/instrument-sans-400-italic.woff2", weight: "400", style: "italic" },
    { path: "../fonts/instrument-sans-500.woff2", weight: "500", style: "normal" },
    { path: "../fonts/instrument-sans-600.woff2", weight: "600", style: "normal" },
  ],
  variable: "--font-sans",
  display: "swap",
});

const mono = localFont({
  src: "../fonts/jetbrains-mono-variable.woff2",
  variable: "--font-mono",
  weight: "100 800",
  display: "swap",
});

const maple = localFont({
  src: [
    { path: "../fonts/maple-mono-400.woff2", weight: "400", style: "normal" },
    { path: "../fonts/maple-mono-500.woff2", weight: "500", style: "normal" },
    { path: "../fonts/maple-mono-600.woff2", weight: "600", style: "normal" },
  ],
  variable: "--font-maple",
  display: "swap",
});

export const metadata: Metadata = {
  title: `${DEFAULT_APP_NAME} — keep what matters`,
  description:
    "A quiet, private pond for the drops you want to keep. Save once, tag automatically, and find it again by meaning.",
  appleWebApp: {
    capable: true,
    title: DEFAULT_APP_NAME,
    statusBarStyle: "black-translucent",
  },
  manifest: "/manifest.webmanifest",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable} ${maple.variable}`} suppressHydrationWarning>
      <head>
        {/* Apply the saved theme, font, and grid before the first paint so nothing flashes. */}
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var d=document.documentElement;d.dataset.theme=localStorage.getItem("pinboard.theme")==="light"?"light":"dark";var f=localStorage.getItem("pinboard.font");d.dataset.font=(f==="sans"||f==="menlo"||f==="maple")?f:"menlo";d.dataset.grid=localStorage.getItem("pinboard.grid")==="off"?"off":"on";}catch(e){}})();`,
          }}
        />
        <link rel="preload" href="/fonts/opencode.otf" as="font" type="font/otf" crossOrigin="anonymous" />
      </head>
      <body>
        <ThemeBoot />
        {children}
      </body>
    </html>
  );
}
