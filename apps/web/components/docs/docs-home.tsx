import {
  BookmarkPlus,
  KeyRound,
  Search,
  Server,
  ShieldCheck,
  Tags,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import type { ReactElement } from "react";
import { BrandMark } from "@/components/brand-mark";
import { DOCS_HOME_SECTIONS, type DocHomeIcon } from "@/lib/docs/content";

const HOME_ICONS: Record<DocHomeIcon, LucideIcon> = {
  bookmark: BookmarkPlus,
  tags: Tags,
  search: Search,
  shield: ShieldCheck,
  key: KeyRound,
  server: Server,
};

const LATTICE_COLS = 12;
const LATTICE_ROWS = 8;
const LATTICE_CELL = 20;

/**
 * Render-style stepped corner lattice: a quiet grid of outlined squares in the
 * bottom-right corner of the hero CTA panel, fading toward the diagonal edge.
 */
const CornerLattice = () => {
  const cells: ReactElement[] = [];
  const maxDistance = LATTICE_COLS + LATTICE_ROWS - 2;
  const minDistance = maxDistance - 9;
  for (let row = 0; row < LATTICE_ROWS; row += 1) {
    for (let col = 0; col < LATTICE_COLS; col += 1) {
      const distance = LATTICE_COLS - 1 - col + (LATTICE_ROWS - 1 - row);
      if (distance > maxDistance - minDistance) continue;
      const strength = 0.3 + (1 - distance / (maxDistance - minDistance)) * 0.7;
      cells.push(
        <rect
          key={`${col}-${row}`}
          x={col * LATTICE_CELL + 0.5}
          y={row * LATTICE_CELL + 0.5}
          width={LATTICE_CELL - 1}
          height={LATTICE_CELL - 1}
          fill="none"
          stroke="currentColor"
          strokeWidth="1"
          opacity={strength}
        />,
      );
    }
  }
  return (
    <svg
      className="docs-home-hero-lattice"
      viewBox={`0 0 ${LATTICE_COLS * LATTICE_CELL} ${LATTICE_ROWS * LATTICE_CELL}`}
      fill="none"
      shapeRendering="crispEdges"
      preserveAspectRatio="xMaxYMax meet"
      aria-hidden="true"
      focusable="false"
    >
      {cells}
    </svg>
  );
};

export const DocsHome = () => (
  <div className="docs-home">
    <h1 className="docs-home-title">Pond Documentation</h1>
    <p className="docs-home-lead">
      A quiet, local-first pond for the links you want to keep. Save a page once, tag it
      on-device, and find it again by meaning.
    </p>

    <div className="docs-home-panel">
      <section className="docs-home-hero" aria-labelledby="docs-home-hero-title">
        <CornerLattice />
        <div className="docs-home-hero-main">
          <div className="docs-home-tile" aria-hidden="true">
            <BrandMark size={24} />
          </div>
          <div className="docs-home-hero-body">
            <h2 id="docs-home-hero-title" className="docs-home-hero-title">
              Drop your first link
            </h2>
            <p className="docs-home-hero-copy">
              Paste a URL into your pond or install the extension to save pages as you browse.
              Tagging runs on your device, and sync stays encrypted before anything leaves it.
            </p>
            <div className="docs-home-actions">
              <Link href="/" className="docs-btn docs-btn--primary">
                Open your pond ›
              </Link>
              <Link href="/docs/quickstart" className="docs-btn">
                Quickstart
              </Link>
              <Link href="/docs/extension" className="docs-btn">
                Install extension
              </Link>
            </div>
          </div>
        </div>
      </section>

      {DOCS_HOME_SECTIONS.map((section) => {
        const headingId = `docs-home-section-${section.id}`;
        return (
          <section key={section.id} className="docs-home-section" aria-labelledby={headingId}>
            <div className="docs-home-section-head">
              <span className="docs-home-section-mark" aria-hidden="true" />
              <h2 id={headingId} className="docs-home-section-title">
                {section.title}
              </h2>
            </div>
            <div className="docs-home-grid">
              {section.cards.map((card) => {
                const Icon = HOME_ICONS[card.icon];
                return (
                  <article key={card.id} className="docs-home-card">
                    <div className="docs-home-card-icon" aria-hidden="true">
                      <Icon size={20} strokeWidth={1.8} />
                    </div>
                    <h3 className="docs-home-card-title">{card.title}</h3>
                    <p className="docs-home-card-copy">{card.description}</p>
                    <div className="docs-home-links">
                      {card.links.map((link) => (
                        <Link
                          key={`${card.id}-${link.slug}`}
                          href={link.href}
                          className="docs-home-link"
                        >
                          {link.label}
                        </Link>
                      ))}
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  </div>
);
