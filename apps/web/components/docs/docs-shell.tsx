"use client";

import {
  BookOpen,
  BookmarkPlus,
  ChevronDown,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Rocket,
  Search,
  Server,
  ShieldCheck,
  Sun,
  X,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { BrandMark } from "@/components/brand-mark";
import { setTheme, useTheme } from "@/lib/client/theme";
import {
  DOCS_NAV,
  DOCS_PAGES,
  getDocHref,
  searchDocs,
  type DocNavIcon,
  type DocSearchResult,
} from "@/lib/docs/content";

const NAV_ICONS: Record<DocNavIcon, LucideIcon> = {
  start: Rocket,
  capture: BookmarkPlus,
  organize: Search,
  security: ShieldCheck,
  server: Server,
};

const ALL_PAGES_RESULTS: DocSearchResult[] = DOCS_PAGES.map((doc) => ({
  slug: doc.slug,
  title: doc.title,
  description: doc.summary,
  href: getDocHref(doc.slug),
  category: doc.category,
  score: 0,
  excerpt: doc.summary,
  matchedHeadings: [],
}));

type SidebarNavProps = {
  pathname: string;
  collapsedGroups: Record<string, boolean>;
  onToggleGroup: (id: string) => void;
  onNavigate?: () => void;
};

const SidebarNav = ({
  pathname,
  collapsedGroups,
  onToggleGroup,
  onNavigate,
}: SidebarNavProps) => (
  <>
    <Link
      href="/docs"
      className={`docs-nav-overview ${pathname === "/docs" ? "is-active" : ""}`}
      aria-current={pathname === "/docs" ? "page" : undefined}
      onClick={onNavigate}
    >
      <BookOpen size={15} strokeWidth={1.7} aria-hidden="true" />
      <span>Overview</span>
    </Link>

    {DOCS_NAV.map((group) => {
      const Icon = NAV_ICONS[group.icon];
      const collapsed = Boolean(collapsedGroups[group.id]);
      const panelId = `docs-group-${group.id}`;
      return (
        <div key={group.id} className="docs-nav-group">
          <button
            type="button"
            className={`docs-nav-group-toggle ${collapsed ? "is-collapsed" : ""}`}
            aria-expanded={!collapsed}
            aria-controls={panelId}
            onClick={() => onToggleGroup(group.id)}
          >
            <Icon className="docs-nav-group-icon" size={14} strokeWidth={1.7} aria-hidden="true" />
            <span className="docs-nav-group-label">{group.title}</span>
            <ChevronDown
              className="docs-nav-chevron"
              size={14}
              strokeWidth={1.7}
              aria-hidden="true"
            />
          </button>
          <div id={panelId} className="docs-nav-group-items" hidden={collapsed}>
            {group.items.map((item) => {
              const active = pathname === item.href;
              return (
                <Link
                  key={item.slug}
                  href={item.href}
                  className={`docs-nav-link ${active ? "is-active" : ""}`}
                  aria-current={active ? "page" : undefined}
                  onClick={onNavigate}
                >
                  {item.title}
                </Link>
              );
            })}
          </div>
        </div>
      );
    })}
  </>
);

type SearchModalProps = {
  onClose: () => void;
};

const SearchModal = ({ onClose }: SearchModalProps) => {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const onCloseRef = useRef(onClose);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    onCloseRef.current = onClose;
  });

  const results = useMemo<DocSearchResult[]>(
    () => (query.trim() ? searchDocs(query) : ALL_PAGES_RESULTS),
    [query],
  );

  // Mount-only: lock page scroll, focus the field, and restore the opener on close.
  useEffect(() => {
    const previousFocus = document.activeElement;
    const body = document.body;
    const previousOverflow = body.style.overflow;
    body.style.overflow = "hidden";

    const frame = window.requestAnimationFrame(() => {
      inputRef.current?.focus({ preventScroll: true });
    });

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      onCloseRef.current();
    };
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("keydown", handleKeyDown);
      body.style.overflow = previousOverflow;
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) {
        previousFocus.focus({ preventScroll: true });
      }
    };
  }, []);

  useEffect(() => {
    document.getElementById(`docs-search-option-${activeIndex}`)?.scrollIntoView({
      block: "nearest",
    });
  }, [activeIndex]);

  const openResult = (result: DocSearchResult | undefined) => {
    if (!result) return;
    onCloseRef.current();
    router.push(result.href);
  };

  const handleInputKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!results.length) return;
      setActiveIndex((index) => (index + 1) % results.length);
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      if (!results.length) return;
      setActiveIndex((index) => (index - 1 + results.length) % results.length);
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      openResult(results[activeIndex] ?? results[0]);
    }
  };

  const activeResult = results[activeIndex];

  return (
    <div className="docs-modal-layer">
      <div
        className="docs-modal-backdrop"
        aria-hidden="true"
        onClick={() => onCloseRef.current()}
      />
      <div
        className="docs-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Search the docs"
      >
        <div className="docs-modal-input-row">
          <Search size={15} strokeWidth={1.8} aria-hidden="true" />
          <input
            ref={inputRef}
            className="docs-modal-input"
            type="text"
            inputMode="search"
            role="combobox"
            aria-label="Search documentation"
            aria-expanded="true"
            aria-autocomplete="list"
            aria-controls="docs-search-results"
            aria-activedescendant={
              activeResult ? `docs-search-option-${activeIndex}` : undefined
            }
            placeholder="Search the docs…"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={handleInputKeyDown}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
          />
          <button
            type="button"
            className="docs-modal-close"
            onClick={() => onCloseRef.current()}
            aria-label="Close search"
          >
            <kbd className="docs-kbd">esc</kbd>
          </button>
        </div>

        <div
          id="docs-search-results"
          className="docs-modal-results"
          role="listbox"
          aria-label="Documentation results"
        >
          {results.length === 0 ? (
            <p className="docs-modal-empty">
              No results for “{query.trim()}”. Try a feature, a shortcut, or an error message.
            </p>
          ) : (
            results.map((result, index) => (
              <Link
                key={result.slug}
                id={`docs-search-option-${index}`}
                href={result.href}
                role="option"
                aria-selected={index === activeIndex}
                className={`docs-search-result ${index === activeIndex ? "is-active" : ""}`}
                onClick={() => onCloseRef.current()}
                onMouseEnter={() => setActiveIndex(index)}
              >
                <span className="docs-search-result-main">
                  <span className="docs-search-result-title">{result.title}</span>
                  <span className="docs-search-result-category">{result.category}</span>
                </span>
                <span className="docs-search-result-desc">
                  {result.excerpt || result.description}
                </span>
              </Link>
            ))
          )}
        </div>

        <div className="docs-modal-foot">
          <span className="docs-modal-hint">
            <kbd className="docs-kbd">↑</kbd>
            <kbd className="docs-kbd">↓</kbd>
            navigate
          </span>
          <span className="docs-modal-hint">
            <kbd className="docs-kbd">↵</kbd>
            open
          </span>
          <span className="docs-modal-hint">
            <kbd className="docs-kbd">esc</kbd>
            close
          </span>
          <span className="docs-modal-foot-spacer" />
          <span className="docs-modal-hint">Search the docs</span>
        </div>
      </div>
    </div>
  );
};

export const DocsShell = ({ children }: { children: React.ReactNode }) => {
  const pathname = usePathname() ?? "";
  const theme = useTheme();
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerPath, setDrawerPath] = useState(pathname);
  const [searchOpen, setSearchOpen] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});

  // The drawer belongs to the route that opened it, so a navigation or back
  // button closes it without a state-syncing effect.
  const drawerVisible = drawerOpen && drawerPath === pathname;
  const docsActive = pathname === "/docs" || pathname.startsWith("/docs/");

  const closeSearch = useCallback(() => setSearchOpen(false), []);
  const closeDrawer = useCallback(() => setDrawerOpen(false), []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setDrawerOpen(false);
        setSearchOpen((open) => !open);
        return;
      }
      if (event.key === "Escape" && drawerVisible && !searchOpen) {
        event.preventDefault();
        setDrawerOpen(false);
        return;
      }
      if (
        event.key === "/" &&
        !searchOpen &&
        !drawerVisible &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey
      ) {
        const target = event.target as HTMLElement | null;
        if (target?.closest("input, textarea, select, [contenteditable='true']")) return;
        event.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [drawerVisible, searchOpen]);

  // Lock page scroll while the drawer is open.
  useEffect(() => {
    if (!drawerVisible) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [drawerVisible]);

  const toggleGroup = useCallback((id: string) => {
    setCollapsedGroups((current) => ({
      ...current,
      [id]: !current[id],
    }));
  }, []);

  const openSearch = () => {
    setDrawerOpen(false);
    setSearchOpen(true);
  };

  return (
    <div className="docs-root">
      <header className="docs-header">
        <div className="docs-topbar">
          <div className="docs-topbar-left">
            <Link href="/" className="docs-brand" aria-label="pond home">
              <BrandMark size={20} />
              <span className="docs-brand-word">pond</span>
            </Link>
            <nav className="docs-topbar-links" aria-label="Primary">
              <Link
                href="/docs"
                className={docsActive ? "is-active" : undefined}
                aria-current={pathname === "/docs" ? "page" : undefined}
              >
                Docs
              </Link>
              <Link href="/privacy">Privacy</Link>
            </nav>
          </div>

          <button
            type="button"
            className="docs-search-trigger"
            onClick={openSearch}
            aria-label="Search the docs"
          >
            <Search size={14} strokeWidth={1.8} aria-hidden="true" />
            <span className="docs-search-trigger-label">Search the docs</span>
            <kbd className="docs-kbd docs-search-trigger-kbd">⌘K</kbd>
          </button>

          <div className="docs-topbar-right">
            <Link href="/" className="docs-open-pond">
              Open pond
            </Link>
          </div>
        </div>

        <div className="docs-mobilebar">
          <button
            type="button"
            className="docs-mobilebar-btn"
            onClick={() => {
              setSearchOpen(false);
              setDrawerPath(pathname);
              setDrawerOpen(true);
            }}
            aria-label="Open documentation navigation"
          >
            <Menu size={18} strokeWidth={1.8} aria-hidden="true" />
            <span>Menu</span>
          </button>
          <button
            type="button"
            className="docs-mobilebar-search"
            onClick={openSearch}
            aria-label="Search the docs"
          >
            <Search size={15} strokeWidth={1.8} aria-hidden="true" />
            <span>Search</span>
          </button>
        </div>
      </header>

      <div className="docs-body">
        <aside
          className={`docs-sidebar ${sidebarCollapsed ? "is-collapsed" : ""}`}
          aria-label="Documentation navigation"
        >
          {sidebarCollapsed ? (
            <button
              type="button"
              className="docs-sidebar-expand"
              onClick={() => setSidebarCollapsed(false)}
              aria-label="Expand sidebar"
              title="Expand sidebar"
            >
              <PanelLeftOpen size={16} strokeWidth={1.7} aria-hidden="true" />
            </button>
          ) : (
            <>
              <div className="docs-sidenav-scroll">
                <nav aria-label="Docs">
                  <SidebarNav
                    pathname={pathname}
                    collapsedGroups={collapsedGroups}
                    onToggleGroup={toggleGroup}
                  />
                </nav>
              </div>
              <div className="docs-sidebar-foot">
                <button
                  type="button"
                  className="docs-sidebar-collapse"
                  onClick={() => setSidebarCollapsed(true)}
                >
                  <PanelLeftClose size={15} strokeWidth={1.7} aria-hidden="true" />
                  <span>Collapse</span>
                </button>
              </div>
            </>
          )}
        </aside>

        <main className="docs-main">{children}</main>
      </div>

      <footer className="docs-footer">
        <div className="docs-footer-left">
          <span className="docs-footer-brand">
            <BrandMark size={15} />
          </span>
          <span className="docs-footer-dot" aria-hidden="true" />
          <span className="docs-footer-text">Local-first · Zero tracking</span>
        </div>
        <div className="docs-footer-right">
          <Link href="/privacy" className="docs-footer-link">
            Privacy
          </Link>
          <div className="docs-theme-toggle" role="group" aria-label="Theme">
            <button
              type="button"
              className={theme === "light" ? "is-active" : undefined}
              aria-pressed={theme === "light"}
              onClick={() => setTheme("light")}
            >
              <Sun size={11} strokeWidth={1.8} aria-hidden="true" />
              <span>Light</span>
            </button>
            <button
              type="button"
              className={theme === "dark" ? "is-active" : undefined}
              aria-pressed={theme === "dark"}
              onClick={() => setTheme("dark")}
            >
              <Moon size={11} strokeWidth={1.8} aria-hidden="true" />
              <span>Dark</span>
            </button>
          </div>
        </div>
      </footer>

      {drawerVisible ? (
        <div className="docs-drawer-layer">
          <div
            className="docs-drawer-backdrop"
            aria-hidden="true"
            onClick={closeDrawer}
          />
          <aside
            className="docs-drawer"
            role="dialog"
            aria-modal="true"
            aria-label="Documentation navigation"
          >
            <div className="docs-drawer-head">
              <Link href="/" className="docs-brand" aria-label="pond home" onClick={closeDrawer}>
                <BrandMark size={20} />
                <span className="docs-brand-word">pond</span>
              </Link>
              <button
                type="button"
                className="docs-drawer-close"
                onClick={closeDrawer}
                aria-label="Close navigation"
              >
                <X size={17} strokeWidth={1.8} aria-hidden="true" />
              </button>
            </div>
            <div className="docs-sidenav-scroll">
              <nav aria-label="Docs">
                <SidebarNav
                  pathname={pathname}
                  collapsedGroups={collapsedGroups}
                  onToggleGroup={toggleGroup}
                  onNavigate={closeDrawer}
                />
              </nav>
            </div>
          </aside>
        </div>
      ) : null}

      {searchOpen ? <SearchModal onClose={closeSearch} /> : null}
    </div>
  );
};
