import Link from "next/link";
import { GetExtension } from "./get-extension";

/**
 * Below the fold of the landing: what pond does, in the landing's own
 * language of outlined squares. Each step has a small block diagram.
 * Static markup and CSS only; the only motion is a slow pulse on one square.
 */

type Cell = 0 | 1 | 2 | 3; // empty, outline, bright outline, filled accent

// 6 × 4 block diagrams, read left to right, top to bottom.
const DIAGRAMS: Record<"save" | "find" | "keep", Cell[]> = {
  // A page (bright frame) dropping into the pond (a cluster).
  save: [
    2, 2, 0, 0, 0, 0,
    2, 2, 0, 1, 0, 0,
    0, 0, 1, 3, 1, 1,
    0, 1, 1, 1, 1, 0,
  ],
  // A scattered field with one match lit up, and its neighbours.
  find: [
    1, 0, 1, 0, 0, 1,
    0, 1, 0, 2, 0, 0,
    1, 0, 2, 3, 2, 0,
    0, 0, 1, 2, 0, 1,
  ],
  // Two clusters, two devices, the same shape, one link between them.
  keep: [
    1, 1, 0, 0, 1, 1,
    1, 3, 0, 0, 3, 1,
    1, 1, 2, 2, 1, 1,
    0, 0, 0, 0, 0, 0,
  ],
};

const STEPS = [
  {
    id: "save" as const,
    index: "01",
    title: "save in one click",
    copy: "The extension keeps the page you are on, with its title, image, and anything you selected. Or paste a link straight into your pond.",
  },
  {
    id: "find" as const,
    index: "02",
    title: "find it by meaning",
    copy: "Search the way you remember it. “night theme” finds the dark mode gallery you saved last spring, and related drops surface beside it.",
  },
  {
    id: "keep" as const,
    index: "03",
    title: "keep it yours",
    copy: "Your pond lives in your browser first. Sign in to sync it across devices, encrypted before it leaves. We can't read a single drop.",
  },
];

const Diagram = ({ cells }: { cells: Cell[] }) => (
  <div className="explainer-diagram" aria-hidden="true">
    {cells.map((cell, index) => (
      <span key={index} className="explainer-cell" data-cell={cell} />
    ))}
  </div>
);

const FACTS = [
  ["local first", "works without an account"],
  ["encrypted", "before anything syncs"],
  ["no tracking", "no ads, no analytics"],
] as const;

export const LandingExplainer = () => (
  <div className="explainer">
    <section className="explainer-steps" aria-labelledby="explainer-title">
      <h2 id="explainer-title" className="explainer-kicker">
        how it works
      </h2>
      <ol className="explainer-grid">
        {STEPS.map((step) => (
          <li key={step.id} className="explainer-step">
            <Diagram cells={DIAGRAMS[step.id]} />
            <span className="explainer-index">{step.index}</span>
            <h3 className="explainer-title">{step.title}</h3>
            <p className="explainer-copy">{step.copy}</p>
          </li>
        ))}
      </ol>
    </section>

    <section className="explainer-facts" aria-label="Privacy">
      {FACTS.map(([label, detail]) => (
        <p key={label} className="explainer-fact">
          <span className="explainer-fact__mark" aria-hidden="true" />
          <span className="explainer-fact__label">{label}</span>
          <span className="explainer-fact__detail">{detail}</span>
        </p>
      ))}
    </section>

    <section className="explainer-extension" aria-labelledby="explainer-extension-title">
      <div>
        <h2 id="explainer-extension-title" className="explainer-title explainer-title--large">
          the extension
        </h2>
        <p className="explainer-copy">
          Save any page from the toolbar, the right-click menu, or{" "}
          <kbd>⌘ ⇧ S</kbd>. It shares your pond with this site, with or without an account.
        </p>
      </div>
      <GetExtension variant="list" />
    </section>

    <footer className="explainer-footer">
      <span>pond</span>
      <nav aria-label="Footer">
        <Link href="/docs">docs</Link>
        <Link href="/privacy">privacy</Link>
      </nav>
    </footer>
  </div>
);
