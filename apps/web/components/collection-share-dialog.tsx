"use client";

import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { Check, Copy, RefreshCw, Share2, Trash2, X } from "lucide-react";
import {
  createBundle,
  filterPinsByBundle,
  type Pin,
  type SavedBundle,
} from "@pinboard/core";
import { TagInput, mergeTagTokens, normalizeTagToken } from "./tag-input";
import { SiteFavicon } from "./site-favicon";
import { dropName } from "./drop-card";
import {
  MAX_SHARED_COLLECTION_ITEMS,
  buildSharedCollectionItems,
  publishCollection,
  unpublishSharedCollection,
  updateSharedCollection,
  useSharedCollections,
} from "@/lib/client/collections";
import styles from "./collection-share-dialog.module.css";

export type CollectionShareDialogProps = {
  open: boolean;
  onClose: () => void;
  pins: Pin[];
  bundles: SavedBundle[];
  initialBundle?: SavedBundle | null;
  onSaveBundle: (bundle: SavedBundle) => void;
};

const subscribeToClient = () => () => {};
const getClientSnapshot = () => true;
const getServerSnapshot = () => false;

const focusableSelector =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const PREVIEW_LIMIT = 6;
const MAX_TITLE_LENGTH = 120;
const MAX_DESCRIPTION_LENGTH = 400;
const MAX_TAGS = 24;
const MAX_TAG_LENGTH = 48;

const formatUpdated = (timestamp: number): string => {
  try {
    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      timeZone: "UTC",
    }).format(new Date(timestamp));
  } catch {
    return new Date(timestamp).toISOString().slice(0, 10);
  }
};

type PanelProps = {
  pins: Pin[];
  bundles: SavedBundle[];
  initialBundle: SavedBundle | null;
  onSaveBundle: (bundle: SavedBundle) => void;
  onClose: () => void;
};

const CollectionSharePanel = ({
  pins,
  bundles,
  initialBundle,
  onSaveBundle,
  onClose,
}: PanelProps) => {
  const titleId = useId();
  const baseId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const publishedRef = useRef<HTMLDivElement>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  const restoreFocusRef = useRef(false);
  const onCloseRef = useRef(onClose);
  const copyTimer = useRef<number | null>(null);

  const shared = useSharedCollections();
  const initialRecord = initialBundle ? shared[initialBundle.id] ?? null : null;

  const [title, setTitle] = useState(initialBundle?.name ?? "");
  const [description, setDescription] = useState("");
  const [tags, setTags] = useState<string[]>(() =>
    mergeTagTokens(initialBundle?.allTags ?? [], initialBundle?.anyTags ?? [], MAX_TAGS),
  );
  const [tagDraft, setTagDraft] = useState("");
  const [matchMode, setMatchMode] = useState<"all" | "any">(() =>
    (initialBundle?.allTags?.length ?? 0) === 0 && (initialBundle?.anyTags?.length ?? 0) > 0
      ? "any"
      : "all",
  );
  const [includeNotes, setIncludeNotes] = useState(() => initialRecord?.includeNotes ?? false);
  const [bundleId, setBundleId] = useState<string | null>(initialBundle?.id ?? null);
  const [createdBundle, setCreatedBundle] = useState<SavedBundle | null>(null);
  const [busy, setBusy] = useState<"save" | "publish" | "update" | "unpublish" | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const [origin] = useState(() => (typeof window === "undefined" ? "" : window.location.origin));

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  // Mounted only while open: remember the opener, lock page scroll, and focus
  // the name field. Only a keyboard dismissal returns focus to the opener.
  useEffect(() => {
    const active = document.activeElement;
    previousFocus.current = active instanceof HTMLElement ? active : null;
    restoreFocusRef.current = false;

    const body = document.body;
    const previousOverflow = body.style.overflow;
    const previousPadding = body.style.paddingRight;
    const scrollbar = window.innerWidth - document.documentElement.clientWidth;

    body.style.overflow = "hidden";
    if (scrollbar > 0) {
      const current = Number.parseFloat(window.getComputedStyle(body).paddingRight) || 0;
      body.style.paddingRight = `${current + scrollbar}px`;
    }

    const frame = window.requestAnimationFrame(() => {
      titleInputRef.current?.focus({ preventScroll: true });
    });

    return () => {
      window.cancelAnimationFrame(frame);
      body.style.overflow = previousOverflow;
      body.style.paddingRight = previousPadding;

      const target = previousFocus.current;
      previousFocus.current = null;
      if (restoreFocusRef.current && target?.isConnected) {
        target.focus({ preventScroll: true });
      }
      restoreFocusRef.current = false;
    };
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      restoreFocusRef.current = true;
      onCloseRef.current();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  useEffect(
    () => () => {
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
    },
    [],
  );

  const handlePanelKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Tab" || !panelRef.current) return;
    const focusable = Array.from(
      panelRef.current.querySelectorAll<HTMLElement>(focusableSelector),
    );
    if (!focusable.length) return;

    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = document.activeElement;

    if (!panelRef.current.contains(active)) {
      event.preventDefault();
      first.focus();
      return;
    }

    if (event.shiftKey && active === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  };

  const closeWithPointer = () => {
    restoreFocusRef.current = false;
    onCloseRef.current();
  };

  const livePins = useMemo(() => pins.filter((pin) => !pin.deleted), [pins]);
  const record = bundleId ? shared[bundleId] ?? null : null;

  const existingBundle = useMemo(() => {
    if (!bundleId) return null;
    return (
      bundles.find((bundle) => bundle.id === bundleId) ??
      (createdBundle?.id === bundleId ? createdBundle : null) ??
      (initialBundle?.id === bundleId ? initialBundle : null)
    );
  }, [bundleId, bundles, createdBundle, initialBundle]);

  const hasOtherFilters = useMemo(() => {
    if (!existingBundle) return false;
    return (
      existingBundle.query.trim().length > 0 ||
      existingBundle.excludedTags.length > 0 ||
      existingBundle.unread !== "all" ||
      existingBundle.archived === "yes"
    );
  }, [existingBundle]);

  const topTags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const pin of livePins) {
      if (pin.archived) continue;
      for (const raw of pin.tags ?? []) {
        const tag = normalizeTagToken(raw);
        if (!tag || tag.length > MAX_TAG_LENGTH) continue;
        counts.set(tag, (counts.get(tag) ?? 0) + 1);
      }
    }
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 12)
      .map(([tag, count]) => ({ tag, count }));
  }, [livePins]);

  const draftBundle = useMemo<SavedBundle>(
    () => ({
      id: existingBundle?.id ?? "draft-collection",
      name: title.trim() || existingBundle?.name || "Untitled collection",
      query: existingBundle?.query ?? "",
      anyTags: matchMode === "any" ? tags : [],
      allTags: matchMode === "all" ? tags : [],
      excludedTags: existingBundle?.excludedTags ?? [],
      unread: existingBundle?.unread ?? "all",
      archived: existingBundle?.archived ?? "no",
      order: existingBundle?.order ?? bundles.length,
      createdAt: existingBundle?.createdAt ?? 0,
    }),
    [existingBundle, title, matchMode, tags, bundles.length],
  );

  const canDefineSelection = tags.length > 0 || hasOtherFilters;

  const matchingPins = useMemo(() => {
    if (!canDefineSelection) return [];
    return filterPinsByBundle(livePins, draftBundle);
  }, [canDefineSelection, livePins, draftBundle]);

  const publishItems = useMemo(
    () => buildSharedCollectionItems(matchingPins, includeNotes),
    [matchingPins, includeNotes],
  );
  const previewPins = matchingPins.slice(0, PREVIEW_LIMIT);

  const trimmedTitle = title.trim();
  const trimmedDescription = description.trim();
  const titleValid = trimmedTitle.length > 0 && trimmedTitle.length <= MAX_TITLE_LENGTH;
  const descriptionValid = trimmedDescription.length <= MAX_DESCRIPTION_LENGTH;
  const canSaveBundle = titleValid && descriptionValid && canDefineSelection;
  const canPublish = canSaveBundle && publishItems.length > 0;

  const shareUrl = record ? (origin ? `${origin}${record.sharePath}` : record.sharePath) : "";

  const toggleTag = (tag: string) => {
    const normalized = normalizeTagToken(tag).slice(0, MAX_TAG_LENGTH);
    if (!normalized) return;
    setTags((current) =>
      current.includes(normalized)
        ? current.filter((item) => item !== normalized)
        : mergeTagTokens(current, [normalized], MAX_TAGS),
    );
  };

  const handleTagsChange = (next: string[]) => {
    setTags(
      mergeTagTokens(
        [],
        next.map((tag) => tag.slice(0, MAX_TAG_LENGTH)),
        MAX_TAGS,
      ),
    );
  };

  const ensureSavedBundle = (): SavedBundle | null => {
    if (!canSaveBundle) return null;
    const name = trimmedTitle;

    if (existingBundle) {
      const next: SavedBundle = {
        ...existingBundle,
        name,
        allTags: matchMode === "all" ? tags : [],
        anyTags: matchMode === "any" ? tags : [],
      };
      onSaveBundle(next);
      if (createdBundle?.id === next.id) setCreatedBundle(next);
      return next;
    }

    const created = createBundle(
      {
        name,
        allTags: matchMode === "all" ? tags : [],
        anyTags: matchMode === "any" ? tags : [],
        archived: "no",
      },
      bundles,
    );
    onSaveBundle(created);
    setBundleId(created.id);
    setCreatedBundle(created);
    return created;
  };

  const handleSave = () => {
    if (!canSaveBundle || busy) return;
    setError(null);
    setNotice(null);
    const saved = ensureSavedBundle();
    if (saved) setNotice(`saved bundle "${saved.name}".`);
  };

  const handlePublish = async () => {
    if (!canPublish || busy) return;
    setBusy("publish");
    setError(null);
    setNotice(null);
    try {
      const saved = ensureSavedBundle();
      if (!saved) return;
      await publishCollection({
        bundleId: saved.id,
        includeNotes,
        title: trimmedTitle,
        description: trimmedDescription,
        tags,
        items: publishItems,
      });
      setNotice("collection published. anyone with the link can read it.");
      window.requestAnimationFrame(() => {
        publishedRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "could not publish this collection.");
    } finally {
      setBusy(null);
    }
  };

  const handleUpdate = async () => {
    if (!record || !canPublish || busy) return;
    setBusy("update");
    setError(null);
    setNotice(null);
    try {
      ensureSavedBundle();
      await updateSharedCollection({
        id: record.id,
        manageToken: record.manageToken,
        bundleId: bundleId ?? undefined,
        includeNotes,
        title: trimmedTitle,
        description: trimmedDescription,
        tags,
        items: publishItems,
      });
      setNotice("snapshot updated.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "could not update the snapshot.");
    } finally {
      setBusy(null);
    }
  };

  const handleUnpublish = async () => {
    if (!record || busy) return;
    setBusy("unpublish");
    setError(null);
    setNotice(null);
    try {
      await unpublishSharedCollection(bundleId ?? record.id);
      setNotice("link unpublished.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "could not unpublish this link.");
    } finally {
      setBusy(null);
    }
  };

  const copyLink = async () => {
    if (!shareUrl) return;
    if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(shareUrl);
      setCopyState("copied");
    } catch {
      setCopyState("failed");
    }
    copyTimer.current = window.setTimeout(() => setCopyState("idle"), 1800);
  };

  const heading = initialBundle ? "share collection" : "build a collection";
  const modeHint = !titleValid
    ? "give this collection a name (1–120 characters)."
    : !canDefineSelection
      ? "pick at least one tag to define this collection."
      : publishItems.length === 0 && matchingPins.length === 0
        ? "no drops match those filters yet."
        : null;

  return (
    <div className={styles.layer}>
      <div className={styles.backdrop} onClick={closeWithPointer} aria-hidden="true" />

      <div
        ref={panelRef}
        className={styles.panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={handlePanelKeyDown}
      >
        <header className={styles.head}>
          <div className={styles.headCopy}>
            <span className={styles.eyebrow}>tag collection</span>
            <h2 id={titleId} className={styles.heading}>
              {heading}
            </h2>
          </div>
          <button
            type="button"
            className={styles.close}
            onClick={closeWithPointer}
            aria-label="close collection dialog"
          >
            <X size={15} strokeWidth={1.6} aria-hidden="true" />
          </button>
        </header>

        <div className={styles.body}>
          <section className={styles.section} aria-labelledby={`${baseId}-basics`}>
            <div className={styles.sectionHead}>
              <span id={`${baseId}-basics`} className={styles.sectionLabel}>
                <span className={styles.sectionIndex}>01</span> name
              </span>
              <span className={styles.sectionHint}>{trimmedTitle.length}/{MAX_TITLE_LENGTH}</span>
            </div>
            <div className={styles.field}>
              <label htmlFor={`${baseId}-title`} className={styles.label}>
                collection name
              </label>
              <input
                ref={titleInputRef}
                id={`${baseId}-title`}
                className={styles.input}
                type="text"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="e.g. design reading"
                maxLength={MAX_TITLE_LENGTH}
                autoComplete="off"
                autoCapitalize="off"
                spellCheck={false}
              />
            </div>
            <div className={styles.field}>
              <label htmlFor={`${baseId}-description`} className={styles.label}>
                short description <span className={styles.optional}>optional</span>
              </label>
              <textarea
                id={`${baseId}-description`}
                className={styles.textarea}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                placeholder="a line about what belongs here"
                rows={2}
                maxLength={MAX_DESCRIPTION_LENGTH}
                spellCheck={false}
              />
            </div>
          </section>

          <section className={styles.section} aria-labelledby={`${baseId}-tags`}>
            <div className={styles.sectionHead}>
              <span id={`${baseId}-tags`} className={styles.sectionLabel}>
                <span className={styles.sectionIndex}>02</span> tags
              </span>
              <span className={styles.sectionHint}>
                {tags.length}/{MAX_TAGS}
              </span>
            </div>
            <TagInput
              value={tags}
              onChange={handleTagsChange}
              draft={tagDraft}
              onDraftChange={setTagDraft}
              placeholder="pick tags, press comma"
              ariaLabel="Collection tags"
              maxTags={MAX_TAGS}
            />

            {topTags.length ? (
              <div className={styles.quickPicks}>
                <span className={styles.quickPicksLabel}>from your pond</span>
                <div className={styles.quickPickList}>
                  {topTags.map(({ tag, count }) => {
                    const active = tags.includes(tag);
                    return (
                      <button
                        key={tag}
                        type="button"
                        className={`${styles.quickTag} ${active ? styles.quickTagActive : ""}`}
                        aria-pressed={active}
                        onClick={() => toggleTag(tag)}
                      >
                        <span className={styles.quickTagHash} aria-hidden="true">
                          #
                        </span>
                        <span className={styles.quickTagLabel}>{tag}</span>
                        <span className={styles.quickTagCount}>{count}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}

            <div className={styles.matchRow}>
              <span className={styles.label}>match</span>
              <div className={styles.matchModes} role="group" aria-label="Tag match mode">
                <button
                  type="button"
                  className={`${styles.modeButton} ${matchMode === "all" ? styles.modeButtonActive : ""}`}
                  aria-pressed={matchMode === "all"}
                  onClick={() => setMatchMode("all")}
                >
                  all tags
                </button>
                <button
                  type="button"
                  className={`${styles.modeButton} ${matchMode === "any" ? styles.modeButtonActive : ""}`}
                  aria-pressed={matchMode === "any"}
                  onClick={() => setMatchMode("any")}
                >
                  any tag
                </button>
              </div>
              <span className={styles.matchHint}>
                {matchMode === "all"
                  ? "drops must carry every tag"
                  : "drops may carry any one tag"}
              </span>
            </div>
          </section>

          <section className={styles.section} aria-labelledby={`${baseId}-preview`}>
            <div className={styles.sectionHead}>
              <span id={`${baseId}-preview`} className={styles.sectionLabel}>
                <span className={styles.sectionIndex}>03</span> live preview
              </span>
              <span className={styles.previewCount} aria-live="polite">
                {matchingPins.length} matching {matchingPins.length === 1 ? "drop" : "drops"}
              </span>
            </div>

            {previewPins.length ? (
              <>
                <ul className={styles.previewList}>
                  {previewPins.map((pin) => (
                    <li key={pin.id} className={styles.previewItem}>
                      <SiteFavicon domain={pin.domain} favicon={pin.favicon} size={16} />
                      <span className={styles.previewTitle}>{dropName(pin)}</span>
                      <span className={styles.previewDomain}>{pin.domain}</span>
                    </li>
                  ))}
                </ul>
                {matchingPins.length > previewPins.length ? (
                  <p className={styles.previewMore}>
                    + {matchingPins.length - previewPins.length} more{" "}
                    {matchingPins.length - previewPins.length === 1 ? "drop" : "drops"}
                    {matchingPins.length > MAX_SHARED_COLLECTION_ITEMS
                      ? ` · snapshot holds the first ${MAX_SHARED_COLLECTION_ITEMS}`
                      : ""}
                  </p>
                ) : null}
              </>
            ) : (
              <p className={styles.previewEmpty}>
                {canDefineSelection
                  ? "nothing matches those filters yet."
                  : "pick one or more tags to see matching drops from your pond."}
              </p>
            )}
            {modeHint ? <p className={styles.hint}>{modeHint}</p> : null}
          </section>

          <section className={styles.section} aria-labelledby={`${baseId}-share`}>
            <div className={styles.sectionHead}>
              <span id={`${baseId}-share`} className={styles.sectionLabel}>
                <span className={styles.sectionIndex}>04</span> share
              </span>
            </div>

            <p className={styles.privacyNotice}>
              Publishing creates a read-only public snapshot of these {publishItems.length} links.
              Your pond stays private and encrypted.
            </p>

            <label className={styles.notesToggle}>
              <input
                type="checkbox"
                className={styles.checkbox}
                checked={includeNotes}
                onChange={(event) => setIncludeNotes(event.target.checked)}
              />
              <span className={styles.notesCopy}>
                <span className={styles.notesLabel}>include personal notes</span>
                <span className={styles.notesHint}>
                  {includeNotes
                    ? "your notes will be included in the public snapshot."
                    : "notes stay private. off by default."}
                </span>
              </span>
            </label>

            <div className={styles.actions}>
              <button
                type="button"
                className="wall-button wall-button--sm"
                onClick={handleSave}
                disabled={!canSaveBundle || busy !== null}
              >
                {busy === "save" ? "saving…" : "save bundle"}
              </button>
              {!record ? (
                <button
                  type="button"
                  className="wall-button wall-button--primary wall-button--sm"
                  onClick={() => void handlePublish()}
                  disabled={!canPublish || busy !== null}
                >
                  <Share2 size={13} strokeWidth={1.8} aria-hidden="true" />
                  {busy === "publish" ? "publishing…" : "create share link"}
                </button>
              ) : null}
            </div>

            {record ? (
              <div ref={publishedRef} className={styles.published}>
                <div className={styles.publishedHead}>
                  <span className={styles.publishedStatus}>
                    <span className={styles.publishedDot} aria-hidden="true" />
                    published
                  </span>
                  <span className={styles.publishedMeta}>
                    {record.itemCount} {record.itemCount === 1 ? "link" : "links"} · updated{" "}
                    {formatUpdated(record.updatedAt)}
                  </span>
                </div>

                <div className={styles.urlRow}>
                  <code className={styles.url} title={shareUrl}>
                    {shareUrl}
                  </code>
                  <button
                    type="button"
                    className={`wall-button wall-button--sm ${styles.copyButton}`}
                    onClick={() => void copyLink()}
                    aria-label={copyState === "copied" ? "Share link copied" : "Copy share link"}
                  >
                    {copyState === "copied" ? (
                      <Check size={13} strokeWidth={1.8} aria-hidden="true" />
                    ) : (
                      <Copy size={13} strokeWidth={1.6} aria-hidden="true" />
                    )}
                    {copyState === "copied"
                      ? "copied"
                      : copyState === "failed"
                        ? "copy failed"
                        : "copy link"}
                  </button>
                  <a
                    className={`wall-button wall-button--sm ${styles.openLink}`}
                    href={record.sharePath}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    open ↗
                  </a>
                </div>

                <div className={styles.publishedActions}>
                  <button
                    type="button"
                    className="wall-button wall-button--sm"
                    onClick={() => void handleUpdate()}
                    disabled={!canPublish || busy !== null}
                  >
                    <RefreshCw size={13} strokeWidth={1.6} aria-hidden="true" />
                    {busy === "update" ? "updating…" : "update snapshot"}
                  </button>
                  <button
                    type="button"
                    className={`wall-button wall-button--sm ${styles.unpublishButton}`}
                    onClick={() => void handleUnpublish()}
                    disabled={busy !== null}
                  >
                    <Trash2 size={13} strokeWidth={1.6} aria-hidden="true" />
                    {busy === "unpublish" ? "unpublishing…" : "unpublish"}
                  </button>
                </div>
                <p className={styles.publishedHint}>
                  update snapshot to re-sync added drops, title, description, notes, or the
                  include-notes setting.
                </p>
              </div>
            ) : null}

            {error ? (
              <p className={styles.error} role="alert">
                {error}
              </p>
            ) : null}
            {notice ? (
              <p className={styles.notice} role="status">
                {notice}
              </p>
            ) : null}
          </section>
        </div>
      </div>
    </div>
  );
};

export const CollectionShareDialog = ({
  open,
  onClose,
  pins,
  bundles,
  initialBundle = null,
  onSaveBundle,
}: CollectionShareDialogProps) => {
  const mounted = useSyncExternalStore(
    subscribeToClient,
    getClientSnapshot,
    getServerSnapshot,
  );

  if (!open || !mounted) return null;

  return createPortal(
    <CollectionSharePanel
      key={initialBundle?.id ?? "new-collection"}
      pins={pins}
      bundles={bundles}
      initialBundle={initialBundle}
      onSaveBundle={onSaveBundle}
      onClose={onClose}
    />,
    document.body,
  );
};

export default CollectionShareDialog;
