import type { Metadata } from "next";
import Link from "next/link";
import { BrandMark } from "@/components/brand-mark";
import "./privacy.css";

export const metadata: Metadata = {
  title: "pond — privacy",
  description: "What pond and its browser extension read, store, and send.",
};

const UPDATED = "December 2026";

type Section = { id: string; title: string; body: React.ReactNode };

const SECTIONS: Section[] = [
  {
    id: "summary",
    title: "in short",
    body: (
      <>
        <p>
          pond is a private place for links you want to keep. It works in your browser first, with
          no account. If you sign in to sync, your drops are encrypted on your device before they
          leave it, and we can&apos;t read them.
        </p>
        <p>We don&apos;t run analytics, show ads, or sell or share anything.</p>
      </>
    ),
  },
  {
    id: "extension",
    title: "what the extension reads",
    body: (
      <>
        <p>Only when you save a page (the button, the right-click menu, or the shortcut), it reads:</p>
        <ul>
          <li>the page address and title</li>
          <li>its description and preview image address</li>
          <li>its icon address</li>
          <li>text you selected, if any, and a note you type</li>
        </ul>
        <p>
          It never reads pages in the background or records your browsing. The only page it runs on
          by itself is the pond website, to share drops you saved in the extension with the site in
          the same browser.
        </p>
        <p>
          If you use the X bookmarks import, it reads the bookmarked posts on the X page you have
          open, only when you press import.
        </p>
      </>
    ),
  },
  {
    id: "device",
    title: "what stays on your device",
    body: (
      <ul>
        <li>your drops, in the browser&apos;s own storage (IndexedDB)</li>
        <li>your settings, such as theme and sync preferences</li>
        <li>
          your pond key, locked with a key this browser creates and can&apos;t export. The recovery
          code is shown once and never stored.
        </li>
        <li>the extension&apos;s connection token, which you can remove at any time</li>
      </ul>
    ),
  },
  {
    id: "server",
    title: "what reaches our server",
    body: (
      <>
        <p>Nothing, unless you sign in and sync. Then the server stores:</p>
        <ul>
          <li>your account: email, name, and how you sign in</li>
          <li>your drops, encrypted on your device. We can&apos;t read titles, links, tags, or notes.</li>
          <li>
            copies of your pond key, each locked by your recovery code or a passkey. Never the key
            itself.
          </li>
          <li>the names of browsers you connected, and when they last synced</li>
          <li>a basic security log of sign-ins and changes to your account</li>
        </ul>
      </>
    ),
  },
  {
    id: "search",
    title: "smart search",
    body: (
      <p>
        Optional, and off until you turn it on. It downloads a language model from this site and runs
        it in your browser. Your drops are read only on your device, and what it produces is
        encrypted with the rest of the drop before it syncs.
      </p>
    ),
  },
  {
    id: "others",
    title: "other services",
    body: (
      <ul>
        <li>Email for sign-in and password resets is sent through Resend.</li>
        <li>If you sign in with Google or GitHub, they confirm who you are. They never see your drops.</li>
        <li>Preview images load straight from the site they belong to, without sending a referrer.</li>
      </ul>
    ),
  },
  {
    id: "delete",
    title: "deleting your data",
    body: (
      <ul>
        <li>Profile → settings → data → delete from this browser removes your pond from one browser.</li>
        <li>
          Profile → settings → account → delete account removes your account, synced pond, history,
          keys, and connected browsers from our server, at once.
        </li>
        <li>Disconnecting the extension stops its access. Removing the extension deletes what it saved.</li>
      </ul>
    ),
  },
];

export default function PrivacyPage() {
  return (
    <main className="privacy">
      <header className="privacy-head">
        <Link href="/" className="privacy-brand" aria-label="pond home">
          <BrandMark size={22} />
          <span>pond</span>
        </Link>
      </header>

      <div className="privacy-body">
        <h1 className="privacy-title">privacy</h1>
        <p className="privacy-updated">updated {UPDATED}</p>

        <nav className="privacy-toc" aria-label="Sections">
          {SECTIONS.map((section, index) => (
            <a key={section.id} href={`#${section.id}`}>
              <span>{String(index + 1).padStart(2, "0")}</span>
              {section.title}
            </a>
          ))}
        </nav>

        {SECTIONS.map((section, index) => (
          <section key={section.id} id={section.id} className="privacy-section">
            <h2>
              <span aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
              {section.title}
            </h2>
            <div className="privacy-text">{section.body}</div>
          </section>
        ))}

        <footer className="privacy-foot">
          <Link href="/docs">docs</Link>
          <Link href="/">back to pond</Link>
        </footer>
      </div>
    </main>
  );
}
