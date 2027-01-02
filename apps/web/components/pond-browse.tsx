"use client";

import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import {
  bundleFromSearch,
  bundleToSearchQuery,
  filterPinsByBundle,
  type Pin,
  type SavedBundle,
} from "@pinboard/core";
import {
  ArrowUpDown,
  Check,
  ChevronDown,
  ListChecks,
  Plus,
  Share2,
  X,
} from "lucide-react";
import { DropCard, dropName } from "./drop-card";
import { TagInput, mergeTagTokens, splitTagTokens } from "./tag-input";
import { CollectionShareDialog } from "./collection-share-dialog";
import { useSharedCollections } from "@/lib/client/collections";
import styles from "./pond-browse.module.css";

export type BulkAction =
  | { kind: "addTags"; tags: string[] }
  | { kind: "markRead" }
  | { kind: "markUnread" }
  | { kind: "archive" }
  | { kind: "unarchive" }
  | { kind: "delete" };

type Filter = "all" | "unread" | "archived";
type Sort = "newest" | "oldest" | "updated" | "title";

type PondBrowseProps = {
  pins: Pin[];
  bundles: SavedBundle[];
  query?: string;
  onOpenPin: (pin: Pin) => void;
  onBulkAction: (ids: string[], action: BulkAction) => Promise<void> | void;
  onSaveBundle: (bundle: SavedBundle) => void;
  onDeleteBundle: (id: string) => void;
  onAddLink?: () => void;
  onOpenImport?: () => void;
  onOpenExtension?: () => void;
};

const PAGE_SIZE = 36;

const FILTERS: ReadonlyArray<{ id: Filter; label: string }> = [
  { id: "all", label: "all" },
  { id: "unread", label: "unread" },
  { id: "archived", label: "archived" },
];

const SORT_OPTIONS: ReadonlyArray<{ id: Sort; shortLabel: string; label: string }> = [
  { id: "newest", shortLabel: "newest", label: "newest first" },
  { id: "oldest", shortLabel: "oldest", label: "oldest first" },
  { id: "updated", shortLabel: "updated", label: "recently updated" },
  { id: "title", shortLabel: "a–z", label: "title a–z" },
];

const sortPins = (pins: Pin[], sort: Sort): Pin[] => {
  const next = [...pins];
  switch (sort) {
    case "newest":
      next.sort((a, b) => b.createdAt - a.createdAt || a.id.localeCompare(b.id));
      break;
    case "oldest":
      next.sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
      break;
    case "updated":
      next.sort(
        (a, b) => b.updatedAt - a.updatedAt || b.createdAt - a.createdAt || a.id.localeCompare(b.id),
      );
      break;
    case "title":
      next.sort(
        (a, b) =>
          dropName(a).localeCompare(dropName(b), undefined, { sensitivity: "base" }) ||
          b.createdAt - a.createdAt,
      );
      break;
  }
  return next;
};

export const PondBrowse = ({
  pins,
  bundles,
  query = "",
  onOpenPin,
  onBulkAction,
  onSaveBundle,
  onDeleteBundle,
  onAddLink,
  onOpenImport,
  onOpenExtension,
}: PondBrowseProps) => {
  const [filter, setFilter] = useState<Filter>("all");
  const [selectedBundleId, setSelectedBundleId] = useState<string | null>(null);
  const [sort, setSort] = useState<Sort>("newest");
  const [sortOpen, setSortOpen] = useState(false);
  const [highlightedSortIndex, setHighlightedSortIndex] = useState(0);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [bulkTags, setBulkTags] = useState<string[]>([]);
  const [bulkTagDraft, setBulkTagDraft] = useState("");
  const [collectionOpen, setCollectionOpen] = useState(false);
  const [collectionBundle, setCollectionBundle] = useState<SavedBundle | null>(null);
  const sharedCollections = useSharedCollections();
  const sortWrapRef = useRef<HTMLDivElement>(null);
  const sortTriggerRef = useRef<HTMLButtonElement>(null);
  const sortMenuId = useId();
  const activeSortIndex = Math.max(
    0,
    SORT_OPTIONS.findIndex((option) => option.id === sort),
  );
  const activeSort = SORT_OPTIONS[activeSortIndex];

  useEffect(() => {
    if (!sortOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (!sortWrapRef.current?.contains(event.target as Node)) {
        setSortOpen(false);
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    return () => document.removeEventListener("mousedown", handlePointerDown);
  }, [sortOpen]);

  const livePins = useMemo(() => pins.filter((pin) => !pin.deleted), [pins]);
  const counts = useMemo(() => {
    let all = 0;
    let unread = 0;
    let archived = 0;
    for (const pin of livePins) {
      if (pin.archived) {
        archived += 1;
        continue;
      }
      all += 1;
      if (pin.unread) unread += 1;
    }
    return { all, unread, archived };
  }, [livePins]);

  const selectedBundle = useMemo(
    () => bundles.find((bundle) => bundle.id === selectedBundleId) ?? null,
    [bundles, selectedBundleId],
  );

  const filtered = useMemo(() => {
    let list: Pin[];
    if (selectedBundle) {
      list = filterPinsByBundle(livePins, selectedBundle);
    } else if (filter === "unread") {
      list = livePins.filter((pin) => !pin.archived && pin.unread);
    } else if (filter === "archived") {
      list = livePins.filter((pin) => pin.archived);
    } else {
      list = livePins.filter((pin) => !pin.archived);
    }
    return sortPins(list, sort);
  }, [filter, livePins, selectedBundle, sort]);

  const shown = filtered.slice(0, limit);
  const selectedPins = useMemo(
    () => livePins.filter((pin) => selectedIds.has(pin.id)),
    [livePins, selectedIds],
  );
  const selectedCount = selectedPins.length;
  const pendingTags = mergeTagTokens(bulkTags, splitTagTokens(bulkTagDraft));

  const activeQuery = query.trim();
  const filterSearch = selectedBundle
    ? bundleToSearchQuery(selectedBundle)
    : [
        activeQuery,
        filter === "unread" ? "is:unread -is:archived" : "",
        filter === "archived" ? "is:archived" : "",
      ]
        .filter(Boolean)
        .join(" ");
  const canSaveBundle = Boolean(selectedBundle || activeQuery || filter !== "all");

  const chooseFilter = (next: Filter) => {
    setFilter(next);
    setSelectedBundleId(null);
    setLimit(PAGE_SIZE);
    setSelectedIds(new Set());
  };

  const toggleBundle = (bundle: SavedBundle) => {
    setSelectedBundleId((current) => (current === bundle.id ? null : bundle.id));
    setLimit(PAGE_SIZE);
    setSelectedIds(new Set());
  };

  const removeBundle = (id: string) => {
    onDeleteBundle(id);
    if (selectedBundleId === id) setSelectedBundleId(null);
    setLimit(PAGE_SIZE);
    setSelectedIds(new Set());
  };

  const openCollection = (bundle: SavedBundle | null = null) => {
    setCollectionBundle(bundle);
    setCollectionOpen(true);
  };

  const closeCollection = () => {
    setCollectionOpen(false);
  };

  const saveCurrentBundle = () => {
    if (!canSaveBundle) return;
    const parts: string[] = [];
    if (selectedBundle) {
      parts.push(selectedBundle.name);
    } else {
      if (activeQuery) parts.push(activeQuery);
      if (filter === "unread") parts.push("unread");
      if (filter === "archived") parts.push("archived");
    }
    const name = (parts.join(" · ") || "bundle").slice(0, 80);
    onSaveBundle(bundleFromSearch(name, filterSearch, bundles));
  };

  const selectSort = (value: Sort) => {
    setSort(value);
    setSortOpen(false);
    setLimit(PAGE_SIZE);
    sortTriggerRef.current?.focus();
  };

  const toggleSortMenu = () => {
    if (sortOpen) {
      setSortOpen(false);
      return;
    }
    setHighlightedSortIndex(activeSortIndex);
    setSortOpen(true);
  };

  const handleSortKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "Escape") {
      if (!sortOpen) return;
      event.preventDefault();
      setSortOpen(false);
      sortTriggerRef.current?.focus();
      return;
    }

    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!sortOpen) {
        setHighlightedSortIndex(activeSortIndex);
        setSortOpen(true);
        return;
      }
      const delta = event.key === "ArrowDown" ? 1 : -1;
      setHighlightedSortIndex(
        (current) => (current + delta + SORT_OPTIONS.length) % SORT_OPTIONS.length,
      );
      return;
    }

    if (sortOpen && (event.key === "Enter" || event.key === " ")) {
      event.preventDefault();
      selectSort(SORT_OPTIONS[highlightedSortIndex].id);
    }
  };

  const toggleSelectMode = () => {
    if (selectMode) setSelectedIds(new Set());
    setSelectMode(!selectMode);
  };

  const toggleSelected = (id: string) => {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAllShown = () => {
    setSelectedIds((current) => {
      const next = new Set(current);
      for (const pin of shown) next.add(pin.id);
      return next;
    });
  };

  const runBulk = async (action: BulkAction) => {
    const ids = selectedPins.map((pin) => pin.id);
    if (!ids.length) return;
    await onBulkAction(ids, action);
    setSelectedIds(new Set());
    if (action.kind === "addTags") {
      setBulkTags([]);
      setBulkTagDraft("");
    }
  };

  const applyTags = () => {
    if (!pendingTags.length) return;
    void runBulk({ kind: "addTags", tags: pendingTags });
  };

  if (livePins.length === 0) {
    return (
      <section className={styles.browse} aria-label="Browse drops">
        <div className={styles.emptyState}>
          <h2 className={styles.emptyTitle}>your pond is empty</h2>
          <p className={styles.emptyCopy}>
            save a link directly, or import your browser bookmarks.
          </p>
          {onAddLink || onOpenImport || onOpenExtension ? (
            <div className={styles.emptyActions}>
              {onAddLink ? (
                <button
                  type="button"
                  className="wall-button wall-button--primary"
                  onClick={onAddLink}
                >
                  + add link
                </button>
              ) : null}
              {onOpenImport ? (
                <button type="button" className="wall-button" onClick={onOpenImport}>
                  import
                </button>
              ) : null}
              {onOpenExtension ? (
                <button type="button" className="wall-button" onClick={onOpenExtension}>
                  get extension
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      </section>
    );
  }

  return (
    <section className={styles.browse} aria-label="Browse drops">
      <div className={styles.toolbar}>
        <div className={styles.tabs} role="group" aria-label="Filter drops">
          {FILTERS.map(({ id, label }) => {
            const active = !selectedBundle && filter === id;
            return (
              <button
                key={id}
                type="button"
                className={`${styles.tab} ${active ? styles.tabActive : ""}`}
                aria-pressed={active}
                onClick={() => chooseFilter(id)}
              >
                {label}
                <span className={styles.tabCount}>{counts[id]}</span>
              </button>
            );
          })}
        </div>

        <div className={styles.controls}>
          <div ref={sortWrapRef} className={styles.sortWrap}>
            <button
              ref={sortTriggerRef}
              type="button"
              className={styles.sortTrigger}
              aria-haspopup="listbox"
              aria-expanded={sortOpen}
              aria-controls={sortMenuId}
              aria-label={`Sort drops: ${activeSort.shortLabel}`}
              onClick={toggleSortMenu}
              onKeyDown={handleSortKeyDown}
            >
              <ArrowUpDown
                size={12}
                strokeWidth={1.6}
                className={styles.sortIcon}
                aria-hidden="true"
              />
              <span className={styles.sortValue}>{activeSort.shortLabel}</span>
              <ChevronDown
                size={12}
                strokeWidth={1.6}
                className={styles.sortChevron}
                aria-hidden="true"
              />
            </button>
            {sortOpen ? (
              <div
                id={sortMenuId}
                className={styles.sortMenu}
                role="listbox"
                aria-label="Sort order"
              >
                {SORT_OPTIONS.map((option, index) => {
                  const selected = option.id === sort;
                  const highlighted = index === highlightedSortIndex;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      tabIndex={-1}
                      className={`${styles.sortOption} ${
                        selected ? styles.sortOptionActive : ""
                      } ${highlighted ? styles.sortOptionHighlighted : ""}`}
                      onMouseEnter={() => setHighlightedSortIndex(index)}
                      onClick={() => selectSort(option.id)}
                    >
                      <span>{option.label}</span>
                      {selected ? (
                        <Check
                          size={12}
                          strokeWidth={2}
                          className={styles.sortCheck}
                          aria-hidden="true"
                        />
                      ) : null}
                    </button>
                  );
                })}
              </div>
            ) : null}
          </div>
          <button
            type="button"
            className={`${styles.controlButton} ${selectMode ? styles.selectOn : ""}`}
            aria-pressed={selectMode}
            onClick={toggleSelectMode}
          >
            {selectMode ? (
              <X size={13} strokeWidth={1.8} aria-hidden="true" />
            ) : (
              <ListChecks size={13} strokeWidth={1.6} aria-hidden="true" />
            )}
            {selectMode ? "done" : "select"}
          </button>
          <button
            type="button"
            className={styles.controlButton}
            aria-haspopup="dialog"
            aria-expanded={collectionOpen}
            onClick={() => openCollection(null)}
          >
            <Share2 size={13} strokeWidth={1.6} aria-hidden="true" />
            share collection
          </button>
          {onAddLink ? (
            <button
              type="button"
              className={`wall-button wall-button--primary wall-button--sm ${styles.addLink}`}
              onClick={onAddLink}
            >
              <Plus size={13} strokeWidth={2} aria-hidden="true" />
              add link
            </button>
          ) : null}
        </div>
      </div>

      {bundles.length || canSaveBundle ? (
        <div className={styles.bundles} role="group" aria-label="Saved bundles">
          {bundles.length ? <span className={styles.bundlesLabel}>bundles</span> : null}
          {bundles.map((bundle) => {
            const active = bundle.id === selectedBundleId;
            const shared = Boolean(sharedCollections[bundle.id]);
            return (
              <span
                key={bundle.id}
                className={`${styles.bundleChip} ${active ? styles.bundleChipActive : ""}`}
              >
                <button
                  type="button"
                  className={styles.bundleSelect}
                  aria-pressed={active}
                  onClick={() => toggleBundle(bundle)}
                >
                  {bundle.name}
                </button>
                <button
                  type="button"
                  className={`${styles.bundleShare} ${shared ? styles.bundleSharePublished : ""}`}
                  aria-label={
                    shared
                      ? `share bundle ${bundle.name} (published collection)`
                      : `share bundle ${bundle.name}`
                  }
                  title={shared ? "published collection" : "share as collection"}
                  onClick={() => openCollection(bundle)}
                >
                  <Share2 size={11} strokeWidth={1.7} aria-hidden="true" />
                  {shared ? <span className={styles.bundleSharedDot} aria-hidden="true" /> : null}
                </button>
                <button
                  type="button"
                  className={styles.bundleRemove}
                  aria-label={`delete bundle ${bundle.name}`}
                  onClick={() => removeBundle(bundle.id)}
                >
                  ×
                </button>
              </span>
            );
          })}
          {canSaveBundle ? (
            <button type="button" className={styles.bundleAdd} onClick={saveCurrentBundle}>
              + bundle
            </button>
          ) : null}
        </div>
      ) : null}

      {selectMode ? (
        <div className={styles.bulkBar} role="group" aria-label="Bulk actions">
          <p className={styles.bulkCount} aria-live="polite">
            {selectedCount} selected
          </p>
          <div className={styles.bulkActions}>
            <button type="button" className={styles.bulkButton} onClick={selectAllShown}>
              select all shown
            </button>
            <button
              type="button"
              className={styles.bulkButton}
              onClick={() => setSelectedIds(new Set())}
              disabled={!selectedCount}
            >
              clear
            </button>

            <form
              className={styles.bulkTagForm}
              onSubmit={(event) => {
                event.preventDefault();
                applyTags();
              }}
            >
              <TagInput
                compact
                className={styles.bulkTagField}
                value={bulkTags}
                onChange={setBulkTags}
                draft={bulkTagDraft}
                onDraftChange={setBulkTagDraft}
                placeholder="add tags…"
                ariaLabel="Tags to add"
              />
              <button
                type="submit"
                className={styles.bulkButton}
                disabled={!selectedCount || !pendingTags.length}
              >
                apply
              </button>
            </form>

            <button
              type="button"
              className={styles.bulkButton}
              onClick={() => void runBulk({ kind: "markRead" })}
              disabled={!selectedCount}
            >
              mark read
            </button>
            <button
              type="button"
              className={styles.bulkButton}
              onClick={() => void runBulk({ kind: "markUnread" })}
              disabled={!selectedCount}
            >
              mark unread
            </button>
            <button
              type="button"
              className={styles.bulkButton}
              onClick={() => void runBulk({ kind: "archive" })}
              disabled={!selectedCount}
            >
              archive
            </button>
            <button
              type="button"
              className={styles.bulkButton}
              onClick={() => void runBulk({ kind: "unarchive" })}
              disabled={!selectedCount}
            >
              unarchive
            </button>
            <button
              type="button"
              className={`${styles.bulkButton} ${styles.bulkButtonDanger}`}
              onClick={() => void runBulk({ kind: "delete" })}
              disabled={!selectedCount}
            >
              delete
            </button>
          </div>
        </div>
      ) : null}

      {shown.length ? (
        <>
          <div className={styles.grid}>
            {shown.map((pin) => {
              const selected = selectedIds.has(pin.id);
              return (
                <div
                  key={pin.id}
                  className={styles.cardWrap}
                  data-selected={selected ? "true" : undefined}
                >
                  <DropCard
                    pin={pin}
                    variant="grid"
                    onOpen={selectMode ? () => toggleSelected(pin.id) : onOpenPin}
                  />
                  {selectMode ? (
                    <span className={styles.check} aria-hidden="true">
                      {selected ? "✓" : ""}
                    </span>
                  ) : null}
                </div>
              );
            })}
          </div>
          {filtered.length > shown.length ? (
            <div className={styles.showMore}>
              <button
                type="button"
                className="wall-button"
                onClick={() => setLimit((current) => current + PAGE_SIZE)}
              >
                show more
                <span className={styles.showMoreCount}>{filtered.length - shown.length} left</span>
              </button>
            </div>
          ) : null}
        </>
      ) : (
        <p className={styles.empty}>nothing in this view.</p>
      )}

      <CollectionShareDialog
        open={collectionOpen}
        onClose={closeCollection}
        pins={livePins}
        bundles={bundles}
        initialBundle={collectionBundle}
        onSaveBundle={onSaveBundle}
      />
    </section>
  );
};
