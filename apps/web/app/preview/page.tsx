import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { Clickon } from "@/components/icon";
import { MotionDemo } from "@/components/preview/motion-demo";
import { PreviewFolder } from "@/components/preview/preview-folder";
import { PreviewGraph } from "@/components/preview/preview-graph";
import { PreviewPin } from "@/components/preview/preview-pin";
import { PreviewPopups } from "@/components/preview/preview-popups";
import { wallPins } from "@/components/preview/fixtures";
import "./preview.css";

export const metadata: Metadata = {
  title: "pond — design system preview",
  description: "Internal visual QA specimen for the pond design system.",
  robots: { index: false, follow: false },
};

const navItems = [
  ["type", "Type"],
  ["material", "Material"],
  ["controls", "Controls"],
  ["fields", "Fields"],
  ["icons", "Icons"],
  ["tags", "Tags"],
  ["wall", "Pond"],
  ["folders", "Folders"],
  ["receipts", "Receipts"],
  ["chrome", "Chrome"],
  ["map", "Map"],
  ["motion", "Motion"],
  ["extension", "Extension"],
  ["settings", "Settings"],
] as const;

const palette = [
  { name: "black", hex: "#08090a", use: "page ground", className: "pv-swatch--black" },
  { name: "surface", hex: "#0e1011", use: "panels", className: "pv-swatch--surface" },
  { name: "line", hex: "#1f2426", use: "1px rules", className: "pv-swatch--line" },
  { name: "paper", hex: "#e4dbc9", use: "evidence", className: "pv-swatch--paper" },
  { name: "amber", hex: "#e0a33e", use: "attention", className: "pv-swatch--amber" },
  { name: "oxblood", hex: "#c04a45", use: "danger", className: "pv-swatch--oxblood" },
];

const buttonRows = [
  { variant: "primary", className: "wall-button--primary", label: "pin it" },
  { variant: "secondary", className: "", label: "open pond" },
  { variant: "quiet", className: "wall-button--quiet", label: "skip for now" },
  { variant: "danger", className: "wall-button--danger", label: "disconnect" },
];

const buttonStates = ["default", "hover", "focus", "disabled"] as const;

const GearIcon = () => <Clickon name="settings" size={14} />;

const SearchIcon = () => <Clickon name="search-file" size={14} />;

const Section = ({
  id,
  title,
  description,
  children,
}: {
  id: string;
  title: string;
  description: string;
  children: ReactNode;
}) => (
  <section id={id} className="pv-section">
    <div className="pv-section__intro">
      <h2>{title}</h2>
      <p>{description}</p>
    </div>
    <div className="pv-section__body">{children}</div>
  </section>
);

export default function PreviewPage() {
  return (
    <div className="pv-page">
      <header className="pv-topline">
        <div className="pv-wrap pv-topline__inner">
          <a className="pv-brand" href="#top" aria-label="pond, back to cover">
            <span className="pv-brand__mark" aria-hidden="true" />
            pond<span>.</span>
          </a>
          <nav className="pv-nav" aria-label="Specimen sections">
            {navItems.map(([id, label]) => (
              <a key={id} href={`#${id}`}>
                {label}
              </a>
            ))}
          </nav>
          <div className="pv-topline__meta">
            <span className="pv-status">
              <span className="pv-status__dot" />
              visual qa
            </span>
          </div>
        </div>
      </header>

      <main>
        <div className="pv-wrap">
          <header className="pv-cover" id="top">
            <div className="pv-cover__field" aria-hidden="true" />
            <div className="pv-cover__type">
              <h1 aria-label="pond.">
                <em>pond</em><span className="pv-cover__dot">.</span>
              </h1>
              <p className="pv-cover__intent">A quiet, private pond for the links you want to keep.</p>
            </div>
          </header>

          <Section
            id="type"
            title="Type"
            description="OpenCode is the wordmark face. Instrument Sans carries the interface. JetBrains Mono is reserved for counts, ids, time, and code."
          >
            <div className="pv-type-board">
              <div className="pv-type-row">
                <div className="pv-type-row__meta">
                  <span className="pv-type-row__name pv-mono">opencode</span>
                  <span className="pv-type-row__role">display / wordmark</span>
                </div>
                <div className="pv-type-row__specimen">
                  <p className="pv-display-sample">pond</p>
                </div>
              </div>

              <div className="pv-type-row">
                <div className="pv-type-row__meta">
                  <span className="pv-type-row__name pv-mono">instrument sans</span>
                  <span className="pv-type-row__role">400 / 500 UI</span>
                </div>
                <div className="pv-type-row__specimen">
                  <div className="pv-sans-samples">
                    <div>
                      <span className="pv-mono">400</span>
                      <p className="pv-sans pv-sans--400">
                        A quiet, private pond for the links you want to keep. Save once, find it
                        again by meaning.
                      </p>
                    </div>
                    <div>
                      <span className="pv-mono">500</span>
                      <p className="pv-sans pv-sans--500">
                        Save once. Tag automatically. Search the pond, not the web.
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              <div className="pv-type-row">
                <div className="pv-type-row__meta">
                  <span className="pv-type-row__name pv-mono">jetbrains mono</span>
                  <span className="pv-type-row__role">data / code</span>
                </div>
                <div className="pv-type-row__specimen">
                  <p className="pv-mono-sample">pin://b_74f2c9a1 · 47 pins · 18 tags · 2 pending</p>
                  <p className="pv-mono-sample pv-mono-sample--muted">
                    2026-11-30 14:32:07 · sync ok · 0.84s
                  </p>
                </div>
              </div>
            </div>

            <div className="pv-type-scale">
              <span>
                <b>display</b>
                <span className="pv-mono">72 / 1.02</span>
              </span>
              <span>
                <b>title</b>
                <span className="pv-mono">22 / 1.2</span>
              </span>
              <span>
                <b>sans</b>
                <span className="pv-mono">15 / 1.55</span>
              </span>
              <span>
                <b>mono</b>
                <span className="pv-mono">11 / 1.4</span>
              </span>
            </div>
          </Section>

          <Section
            id="material"
            title="Material"
            description="A dark ground with one warm material for evidence. Rules are always one pixel. Nothing floats: every surface is pinned in place."
          >
            <div className="pv-swatch-grid">
              {palette.map((swatch) => (
                <article key={swatch.name} className={`pv-swatch ${swatch.className}`}>
                  <div className="pv-swatch__chip">
                    <span className="pv-swatch__mark" aria-hidden="true">
                      Aa
                    </span>
                    <span className="pv-swatch__hex pv-mono">{swatch.hex}</span>
                  </div>
                  <div className="pv-swatch__caption">
                    <span>{swatch.name}</span>
                    <span>{swatch.use}</span>
                  </div>
                </article>
              ))}
            </div>

            <div className="pv-materials">
              <div className="pv-material pv-material--grid">
                <span className="pv-material__tag pv-mono">grid / 88px</span>
              </div>
              <div className="pv-material pv-material--hatch">
                <span className="pv-material__tag pv-mono">hatch / 10px</span>
              </div>
            </div>

            <p className="pv-token-line pv-mono">
              ink #e8eaeb &middot; muted #7b8487 &middot; faint #4d5558 &middot; line-strong #2c3335
              &middot; paper-ink #1b1815
            </p>
          </Section>

          <Section
            id="controls"
            title="Controls"
            description="Four button voices, four states. Hover and focus are forced here for inspection; disabled stays visibly inert."
          >
            <div className="pv-matrix__scroll">
              <div className="pv-matrix">
                <div className="pv-matrix__headrow">
                  <span className="pv-matrix__corner">variant / state</span>
                  {buttonStates.map((state) => (
                    <span key={state} className="pv-matrix__head">
                      {state}
                    </span>
                  ))}
                </div>
                {buttonRows.map((row) => (
                  <div key={row.variant} className="pv-matrix__row">
                    <span className="pv-matrix__rowlabel">{row.variant}</span>
                    {buttonStates.map((state) => {
                      const hover = state === "hover" ? ` pv-force-hover pv-force-hover--${row.variant}` : "";
                      const focus = state === "focus" ? " pv-force-focus" : "";
                      return (
                        <div key={state} className="pv-matrix__cell">
                          <button
                            type="button"
                            className={`wall-button ${row.className}${hover}${focus}`}
                            disabled={state === "disabled"}
                          >
                            {row.label}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
            <p className="pv-caption">
              focus: 1px ink ring, 3px offset &middot; hover: a 1px border shift or hatch fill only
              &middot; primary hatch inverted here for legibility
            </p>
          </Section>

          <Section
            id="fields"
            title="Fields"
            description="Underline fields for capture. Search gets a larger hit area. The pond key is the one piece of evidence that lives on paper."
          >
            <div className="pv-fields-grid">
              <div className="pv-field">
                <label className="pv-field__label" htmlFor="pv-save-url">
                  save a link
                </label>
                <input
                  id="pv-save-url"
                  className="wall-input"
                  defaultValue="are.na/editorial/designing-for-the-long-now"
                  spellCheck={false}
                />
                <p className="pv-field__hint">bare domains get https:// automatically</p>
              </div>

              <div className="pv-field">
                <label className="pv-field__label" htmlFor="pv-search">
                  search the pond
                </label>
                <div className="pv-search">
                  <SearchIcon />
                  <input id="pv-search" placeholder="search by meaning" />
                  <span className="pv-search__key pv-mono">&#8984;K</span>
                </div>
                <p className="pv-field__hint">title, summary, tags, and semantic neighbours</p>
              </div>

              <div className="pv-field">
                <label className="pv-field__label" htmlFor="pv-note">
                  note
                </label>
                <textarea
                  id="pv-note"
                  className="wall-textarea"
                  rows={3}
                  defaultValue="The part about slow interfaces stuck."
                />
                <p className="pv-field__hint">optional · saved with the pin</p>
              </div>

              <div className="pv-field">
                <span className="pv-field__label">pond key</span>
                <div className="pv-code-slip wall-paper">
                  <div className="pv-code-slip__head">
                    <span className="pv-mono">sync code</span>
                    <span className="pv-mono">private</span>
                  </div>
                  <code className="wall-code">pinboard://b_74f2c9a1.h7m2q8</code>
                  <div className="pv-code-slip__foot">
                    <span>one key, all devices</span>
                    <span className="pv-code-slip__copy">copy</span>
                  </div>
                </div>
              </div>
            </div>
          </Section>

          <Section
            id="icons"
            title="Icons"
            description="Clickons carries the interface voice: filled 24px marks, currentColor, no icon font. The pond mark is one glyph from the same set."
          >
            <div className="pv-icons">
              {[
                ["wall", "wall"],
                ["pin", "pin"],
                ["link", "open"],
                ["search-file", "search"],
                ["settings", "settings"],
                ["copy", "copy"],
                ["trash", "delete"],
                ["folder", "folder"],
                ["add-file", "add file"],
                ["cancel", "close"],
                ["download", "export"],
                ["maximize", "fit"],
              ].map(([name, label]) => (
                <div className="pv-icon" key={name}>
                  <span className="pv-icon__glyph">
                    <Clickon name={name as Parameters<typeof Clickon>[0]["name"]} size={24} />
                  </span>
                  <span className="pv-icon__label">{label}</span>
                  <span className="pv-icon__name">{name}</span>
                </div>
              ))}
            </div>
            <a className="pv-icon-link" href="/icons/clickons/preview.html" target="_blank" rel="noreferrer">
              all 502 Clickons icons →
            </a>
          </Section>

          <Section
            id="tags"
            title="Tags"
            description="Tags are lowercase, compact, and quiet until they are doing work. Active tags gain a rule and a raised surface; counts stay one step fainter."
          >
            <div className="pv-tag-board">
              <div className="pv-tag-line">
                <span className="pv-tag-line__label">default</span>
                <div className="pv-tag-line__items">
                  {["design", "reading", "research", "tools"].map((tag) => (
                    <span key={tag} className="wall-tag">
                      {tag}
                    </span>
                  ))}
                </div>
              </div>
              <div className="pv-tag-line">
                <span className="pv-tag-line__label">active</span>
                <div className="pv-tag-line__items">
                  <span className="wall-tag is-active">
                    interface <span className="wall-tag__count">12</span>
                  </span>
                  <span className="wall-tag">attention</span>
                </div>
              </div>
              <div className="pv-tag-line">
                <span className="pv-tag-line__label">count</span>
                <div className="pv-tag-line__items">
                  <span className="wall-tag">
                    research <span className="wall-tag__count">8</span>
                  </span>
                  <span className="wall-tag">
                    visual <span className="wall-tag__count">24</span>
                  </span>
                  <span className="wall-tag">
                    typography <span className="wall-tag__count">6</span>
                  </span>
                </div>
              </div>
            </div>

            <div className="pv-tag-board pv-tag-board--paper wall-paper">
              <div className="pv-tag-line">
                <span className="pv-tag-line__label">on paper</span>
                <div className="pv-tag-line__items">
                  <span className="wall-tag">design</span>
                  <span className="wall-tag is-active">
                    interface <span className="wall-tag__count">12</span>
                  </span>
                  <span className="wall-tag">
                    reading <span className="wall-tag__count">9</span>
                  </span>
                </div>
              </div>
            </div>
          </Section>

          <Section
            id="wall"
            title="Pond"
            description="The pond view is a three-column masonry of evidence. Paper marks the selected pin; pending pins keep their shape while the page is read and tagged."
          >
            <div className="pv-wall">
              <div className="pv-wall__head">
                <span>latest</span>
                <span className="pv-mono">6 shown / 47 pins</span>
              </div>
              <div className="pv-wall__columns">
                {wallPins.map((pin) => (
                  <PreviewPin
                    key={`${pin.domain}-${pin.title}`}
                    pin={pin}
                    variant={pin.variant}
                    caption={pin.caption}
                  />
                ))}
              </div>
            </div>
            <p className="pv-caption">
              three-column context &middot; captions are QA labels, not product chrome
            </p>
          </Section>

          <Section
            id="folders"
            title="Folders"
            description="A stack of papers tucked into a folder. Closed hides the contents; open exposes the sheets; active selects one sheet and marks the frame in amber. All three states are CSS transitions."
          >
            <div className="pv-folders">
              <PreviewFolder state="closed" />
              <PreviewFolder state="open" />
              <PreviewFolder state="active" />
            </div>
            <p className="pv-credit">
              Folder interaction inspired by RareUI; CSS reinterpretation.
            </p>
          </Section>

          <Section
            id="receipts"
            title="Receipts"
            description="Saving leaves a paper trace. The empty state holds its shape and gives one clear next action."
          >
            <div className="pv-duo">
              <div className="pv-receipt wall-receipt">
                <div className="pv-receipt__head">
                  <span>save receipt</span>
                  <span className="pv-mono">no. 0047</span>
                </div>
                <h3 className="pv-receipt__title">The garden and the stream</h3>
                <dl className="pv-receipt__rows">
                  <div>
                    <dt>from</dt>
                    <dd className="pv-mono">stripe.com</dd>
                  </div>
                  <div>
                    <dt>tags</dt>
                    <dd className="pv-mono">systems, reading</dd>
                  </div>
                  <div>
                    <dt>saved</dt>
                    <dd className="pv-mono">2026-11-30 14:32</dd>
                  </div>
                </dl>
                <div className="pv-receipt__tags">
                  <span>systems</span>
                  <span>reading</span>
                </div>
                <div className="pv-receipt__foot">
                  <span>the pond</span>
                  <span className="pv-mono">synced</span>
                </div>
              </div>

              <div className="pv-empty">
                <svg
                  className="pv-empty__graphic"
                  viewBox="0 0 180 96"
                  aria-hidden="true"
                >
                  <path d="M43 49L86 30L126 53" className="pv-empty__edge" />
                  <path d="M53 67L91 58L136 72" className="pv-empty__edge pv-empty__edge--semantic" />
                  <rect x="35" y="41" width="13" height="13" className="pv-empty__node" />
                  <rect x="80" y="23" width="13" height="13" className="pv-empty__node" />
                  <rect x="121" y="46" width="13" height="13" className="pv-empty__node" />
                  <rect x="45" y="61" width="13" height="13" className="pv-empty__node pv-empty__node--faint" />
                  <rect x="130" y="66" width="13" height="13" className="pv-empty__node pv-empty__node--pending" />
                </svg>
                <span className="wall-status">
                  <span className="wall-status__dot" />
                  waiting for the first pin
                </span>
                <h3>the pond is empty.</h3>
                <p>Start with something you liked today. The summary, tags, and map happen after.</p>
                <span className="wall-button wall-button--primary"><Clickon name="pin" size={12} /> pin something</span>
                <span className="pv-empty__meta pv-mono">0 pins &middot; 0 tags &middot; no map yet</span>
              </div>
            </div>
          </Section>

          <Section
            id="chrome"
            title="Chrome"
            description="The top bar stays quiet: a wordmark, a sync state, settings. The save bar is the loudest thing on the pond and still uses one line."
          >
            <div className="pv-chrome">
              <div className="pv-chrome__top">
                <span className="pv-chrome__brand">
                  <Clickon name="wall" size={14} />
                  pond<span>.</span>
                </span>
                <div className="pv-chrome__actions">
                  <span className="wall-status wall-status--ok">
                    <span className="wall-status__dot" />
                    synced just now
                  </span>
                  <span className="pv-icon-button" aria-hidden="true">
                    <GearIcon />
                  </span>
                </div>
              </div>
              <div className="pv-chrome__save">
                <div className="pv-save-field">
                  <span className="pv-save-field__plus" aria-hidden="true">+</span>
                  <input aria-label="Preview save field" placeholder="paste a link you liked&hellip;" />
                </div>
                <span className="wall-button wall-button--primary"><Clickon name="pin" size={12} /> pin it</span>
              </div>
              <div className="pv-chrome__sub">
                <span className="pv-chrome__note">+ add a note</span>
                <span className="pv-mono">tags and the map happen automatically</span>
              </div>
            </div>
            <p className="pv-caption">top bar / save bar &middot; 1440px composition</p>
          </Section>

          <Section
            id="map"
            title="Map"
            description="A static specimen of the graph language: square nodes, hollow pending nodes, solid tag edges, dashed semantic edges, labels, cluster outlines, and a mini-map."
          >
            <PreviewGraph />
          </Section>

          <Section
            id="motion"
            title="Motion"
            description="One settle on arrival, nothing ambient. The 180ms rise is enough to say a pin landed, then the pond holds still."
          >
            <MotionDemo />
            <p className="pv-caption">
              reduced motion keeps the final state and removes the travel
            </p>
          </Section>

          <Section
            id="extension"
            title="Extension"
            description="Static 360px frames for the popup. Save, success, and settings use the same pond tokens but compress them to a single column."
          >
            <PreviewPopups />
          </Section>

          <Section
            id="settings"
            title="Settings"
            description="Pond facts in rows, the sync code on paper, destructive action kept separate. Disconnect is confirmed in a dialog, never at the row."
          >
            <div className="pv-settings-layout">
              <div className="pv-settings-panel">
                <div className="pv-settings-head">
                  <h3>your pond.</h3>
                  <span className="pv-mono">settings</span>
                </div>
                <dl className="pv-settings-rows">
                  <div>
                    <dt>pins on this device</dt>
                    <dd className="pv-mono">47</dd>
                  </div>
                  <div>
                    <dt>last sync</dt>
                    <dd className="pv-mono">2 min ago</dd>
                  </div>
                  <div>
                    <dt>pond id</dt>
                    <dd className="pv-mono">b_74f2c9a1</dd>
                  </div>
                  <div>
                    <dt>pending enrichment</dt>
                    <dd className="pv-mono">2</dd>
                  </div>
                </dl>

                <div className="pv-settings-code wall-paper">
                  <div className="pv-settings-code__head">
                    <span className="pv-mono">sync code</span>
                    <span className="pv-mono">private</span>
                  </div>
                  <code className="wall-code">pinboard://b_74f2c9a1.h7m2q8</code>
                  <div className="pv-settings-code__foot">
                    <span>Treat this like a password.</span>
                    <span className="pv-settings-code__copy">copy</span>
                  </div>
                </div>

                <div className="pv-settings-actions">
                  <span className="wall-button">sync now</span>
                  <span className="wall-button">export json</span>
                </div>

                <div className="pv-settings-danger">
                  <span className="pv-settings-danger__title">Danger zone</span>
                  <span className="pv-settings-danger__link">disconnect this browser</span>
                </div>
              </div>

              <figure className="pv-dialog-figure">
                <div className="pv-dialog-stage">
                  <div className="pv-dialog">
                    <span className="pv-dialog__mark" aria-hidden="true" />
                    <h3>disconnect this browser?</h3>
                    <p>
                      This removes the local cache from this device. The server copy stays encrypted
                      and can be restored with your sync code.
                    </p>
                    <div className="pv-dialog__actions">
                      <span className="wall-button wall-button--danger">yes, disconnect</span>
                      <span className="wall-button">cancel</span>
                    </div>
                    <span className="pv-dialog__meta pv-mono">local cache &middot; 47 pins</span>
                  </div>
                </div>
                <figcaption>disconnect dialog &middot; static</figcaption>
              </figure>
            </div>
          </Section>

          <footer className="pv-footer">
            <div>
              <p>Folder interaction inspired by RareUI; CSS reinterpretation.</p>
              <p className="pv-mono">
                wall.css tokens &middot; OpenCode / Instrument Sans / JetBrains Mono &middot; preview only
              </p>
            </div>
            <Link className="pv-footer__link" href="/">
              open the app <span aria-hidden="true">&#8599;</span>
            </Link>
            <span className="pv-footer__meta pv-mono">noindex</span>
          </footer>
        </div>
      </main>
    </div>
  );
}
