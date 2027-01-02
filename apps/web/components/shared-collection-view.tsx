"use client";

import Link from "next/link";
import { Check, Copy, Moon, Search, Sun } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { BrandMark } from "./brand-mark";
import { SiteFavicon } from "./site-favicon";
import { setTheme, useTheme } from "@/lib/client/theme";
import type { SharedCollection, SharedCollectionItem } from "@/lib/server/collections";
import styles from "./shared-collection-view.module.css";

type SharedCollectionViewProps = {
  collection: SharedCollection;
};

const formatUpdated = (timestamp: number): string => {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return "unknown";
  try {
    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      timeZone: "UTC",
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
};

const SharedCard = ({ item }: { item: SharedCollectionItem }) => (
  <a className={styles.card} href={item.url} target="_blank" rel="noopener noreferrer">
    <span className={styles.cardHead}>
      <SiteFavicon
        className={styles.cardFavicon}
        domain={item.domain}
        favicon={item.favicon}
        size={20}
      />
      <span className={styles.cardTitle}>{item.title}</span>
    </span>
    {item.description ? <span className={styles.cardDescription}>{item.description}</span> : null}
    {item.note ? (
      <span className={styles.cardNote}>
        <span className={styles.cardNoteLabel}>note</span>
        <span className={styles.cardNoteText}>{item.note}</span>
      </span>
    ) : null}
    {item.tags.length ? (
      <span className={styles.cardTags}>
        {item.tags.map((tag, index) => (
          <span key={`${tag}-${index}`} className={styles.cardTag}>
            <span className={styles.cardTagHash} aria-hidden="true">
              #
            </span>
            {tag}
          </span>
        ))}
      </span>
    ) : null}
    <span className={styles.cardFoot}>
      <span className={styles.cardDomain}>{item.domain}</span>
      <span className={styles.cardArrow} aria-hidden="true">
        ↗
      </span>
    </span>
  </a>
);

export const SharedCollectionView = ({ collection }: SharedCollectionViewProps) => {
  const theme = useTheme();
  const [query, setQuery] = useState("");
  const [activeTag, setActiveTag] = useState<string | null>(null);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const copyTimer = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
    },
    [],
  );

  const normalizedQuery = query.trim().toLowerCase();
  const hasFilters = Boolean(activeTag || normalizedQuery);

  const filteredItems = useMemo(() => {
    const terms = normalizedQuery.split(/\s+/).filter(Boolean);
    return collection.items.filter((item) => {
      if (activeTag && !item.tags.includes(activeTag)) return false;
      if (!terms.length) return true;
      const haystack = [
        item.title,
        item.description ?? "",
        item.note ?? "",
        item.domain,
        item.url,
        ...item.tags,
      ]
        .join("\n")
        .toLowerCase();
      return terms.every((term) => haystack.includes(term));
    });
  }, [collection.items, activeTag, normalizedQuery]);

  const copyLink = async () => {
    if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard unavailable");
      const url = `${window.location.origin}${window.location.pathname}`;
      await navigator.clipboard.writeText(url);
      setCopyState("copied");
    } catch {
      setCopyState("failed");
    }
    copyTimer.current = window.setTimeout(() => setCopyState("idle"), 1800);
  };

  const clearFilters = () => {
    setQuery("");
    setActiveTag(null);
  };

  return (
    <div className={styles.page}>
      <header className={styles.topbar}>
        <Link href="/" className={styles.brand} aria-label="pond home">
          <BrandMark size={20} />
          <span className={styles.brandWord}>pond</span>
        </Link>
        <nav className={styles.topbarRight} aria-label="Primary">
          <Link href="/docs" className={styles.topbarLink}>
            docs
          </Link>
          <div className={styles.themeToggle} role="group" aria-label="Theme">
            <button
              type="button"
              className={`${styles.themeButton} ${theme === "dark" ? styles.themeButtonActive : ""}`}
              aria-pressed={theme === "dark"}
              aria-label="Dark theme"
              onClick={() => setTheme("dark")}
            >
              <Moon size={11} strokeWidth={1.8} aria-hidden="true" />
              <span className={styles.themeLabel}>dark</span>
            </button>
            <button
              type="button"
              className={`${styles.themeButton} ${theme === "light" ? styles.themeButtonActive : ""}`}
              aria-pressed={theme === "light"}
              aria-label="Light theme"
              onClick={() => setTheme("light")}
            >
              <Sun size={11} strokeWidth={1.8} aria-hidden="true" />
              <span className={styles.themeLabel}>light</span>
            </button>
          </div>
          <Link href="/" className={styles.openPond}>
            open pond
          </Link>
        </nav>
      </header>

      <main className={styles.main}>
        <section className={styles.hero} aria-labelledby="collection-title">
          <span className={styles.eyebrow}>
            <span className={styles.eyebrowDot} aria-hidden="true" />
            shared collection
          </span>
          <h1 id="collection-title" className={styles.title}>
            {collection.title}
          </h1>
          {collection.description ? (
            <p className={styles.description}>{collection.description}</p>
          ) : null}

          <div className={styles.metaRow}>
            <span className={styles.metaStrong}>
              {collection.itemCount} {collection.itemCount === 1 ? "link" : "links"}
            </span>
            <span className={styles.metaSep} aria-hidden="true">
              /
            </span>
            <span className={styles.meta}>updated {formatUpdated(collection.updatedAt)}</span>
          </div>

          {collection.tags.length ? (
            <div className={styles.filterTags} role="group" aria-label="Filter by tag">
              <button
                type="button"
                className={`${styles.tagFilter} ${activeTag === null ? styles.tagFilterActive : ""}`}
                aria-pressed={activeTag === null}
                onClick={() => setActiveTag(null)}
              >
                all
              </button>
              {collection.tags.map((tag) => {
                const active = activeTag === tag;
                return (
                  <button
                    key={tag}
                    type="button"
                    className={`${styles.tagFilter} ${active ? styles.tagFilterActive : ""}`}
                    aria-pressed={active}
                    onClick={() => setActiveTag((current) => (current === tag ? null : tag))}
                  >
                    <span className={styles.tagHash} aria-hidden="true">
                      #
                    </span>
                    {tag}
                  </button>
                );
              })}
            </div>
          ) : null}

          <div className={styles.searchRow}>
            <div className={styles.searchBox}>
              <Search size={14} strokeWidth={1.8} className={styles.searchIcon} aria-hidden="true" />
              <input
                className={styles.searchInput}
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="search this collection…"
                aria-label="Search this collection"
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
              />
              {query ? (
                <button
                  type="button"
                  className={styles.searchClear}
                  onClick={() => setQuery("")}
                  aria-label="Clear search"
                >
                  ×
                </button>
              ) : null}
            </div>
            <button
              type="button"
              className={`wall-button wall-button--sm ${styles.copyButton}`}
              onClick={() => void copyLink()}
              aria-label={copyState === "copied" ? "Link copied" : "Copy link to this collection"}
            >
              {copyState === "copied" ? (
                <Check size={13} strokeWidth={1.8} aria-hidden="true" />
              ) : (
                <Copy size={13} strokeWidth={1.6} aria-hidden="true" />
              )}
              {copyState === "copied" ? "copied" : copyState === "failed" ? "copy failed" : "copy link"}
            </button>
          </div>
        </section>

        {filteredItems.length ? (
          <section aria-label="Collection links">
            {hasFilters ? (
              <p className={styles.resultCount} aria-live="polite">
                showing {filteredItems.length} of {collection.items.length}
              </p>
            ) : null}
            <div className={styles.grid}>
              {filteredItems.map((item, index) => (
                <SharedCard key={`${item.url}-${index}`} item={item} />
              ))}
            </div>
          </section>
        ) : (
          <div className={styles.emptyState}>
            <p className={styles.emptyTitle}>nothing matches that.</p>
            <button type="button" className="wall-button wall-button--sm" onClick={clearFilters}>
              clear filters
            </button>
          </div>
        )}
      </main>

      <footer className={styles.footer}>
        <span className={styles.footerText}>
          <BrandMark size={12} />
          shared from pond <span aria-hidden="true">·</span> local-first bookmarking
        </span>
        <Link href="/" className={styles.footerLink}>
          open pond ↗
        </Link>
      </footer>
    </div>
  );
};

export default SharedCollectionView;
