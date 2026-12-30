"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { createPortal } from "react-dom";
import { relatedPins, type Pin } from "@pinboard/core";
import { DropCard, dropInitial, dropName } from "./drop-card";
import { TagInput, mergeTagTokens, splitTagTokens } from "./tag-input";
import styles from "./drop-sheet.module.css";

export type DropSheetUpdate = {
  title: string;
  tags: string[];
  note: string;
};

type EditDraft = {
  pinId: string;
  title: string;
  tags: string[];
  tagDraft: string;
  note: string;
  saving: boolean;
};

type DropSheetProps = {
  pin: Pin | null;
  pins: Pin[];
  onClose: () => void;
  onSelect: (pin: Pin) => void;
  onSelectTag?: (tag: string) => void;
  onToggleUnread?: (pin: Pin) => void | Promise<void>;
  onToggleArchive?: (pin: Pin) => void | Promise<void>;
  onUpdate?: (id: string, input: DropSheetUpdate) => void | Promise<void>;
  onDelete?: (pin: Pin) => void | Promise<void>;
};

const subscribeToClient = () => () => {};
const getClientSnapshot = () => true;
const getServerSnapshot = () => false;

const faviconFor = (pin: Pick<Pin, "favicon" | "domain">): string => {
  const explicit = pin.favicon?.trim();
  if (explicit) return explicit;
  const host = pin.domain?.trim() ?? "";
  return host.includes(".") ? `/api/favicon?domain=${encodeURIComponent(host)}` : "";
};

const formatAdded = (timestamp: number): string => {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
};

const cleanUrl = (value: string): string => {
  try {
    const parsed = new URL(value);
    const host = parsed.hostname.replace(/^www\./i, "");
    const path = `${parsed.pathname}${parsed.search}${parsed.hash}`.replace(/\/$/, "");
    return `${host}${path === "/" ? "" : path}`;
  } catch {
    return value.replace(/^https?:\/\//i, "").replace(/^www\./i, "");
  }
};

export const DropSheet = ({
  pin,
  pins,
  onClose,
  onSelect,
  onSelectTag,
  onToggleUnread,
  onToggleArchive,
  onUpdate,
  onDelete,
}: DropSheetProps) => {
  const mounted = useSyncExternalStore(
    subscribeToClient,
    getClientSnapshot,
    getServerSnapshot,
  );
  const titleId = useId();
  const editTitleId = useId();
  const editTagsId = useId();
  const editNoteId = useId();
  const isOpen = pin !== null;
  const pinId = pin?.id ?? null;

  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const editTitleRef = useRef<HTMLInputElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  const restoreFocusRef = useRef(false);
  const onCloseRef = useRef(onClose);
  const [brokenImage, setBrokenImage] = useState<string | null>(null);
  const [brokenFavicon, setBrokenFavicon] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<EditDraft | null>(null);
  const editing = editDraft !== null && pinId !== null && editDraft.pinId === pinId;
  const saving = editing && editDraft !== null && editDraft.saving;

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  // Remember where focus came from, and put it back only when the sheet is
  // dismissed from the keyboard so a pointer close never flashes a focus ring.
  useEffect(() => {
    if (!isOpen) return;
    const active = document.activeElement;
    previousFocus.current = active instanceof HTMLElement ? active : null;
    restoreFocusRef.current = false;

    return () => {
      const target = previousFocus.current;
      previousFocus.current = null;
      if (restoreFocusRef.current && target?.isConnected) {
        target.focus({ preventScroll: true });
      }
      restoreFocusRef.current = false;
    };
  }, [isOpen]);

  // Move focus to the panel on open and on in-place pin changes. The panel
  // itself carries no outline, so the sheet opens without a stray focus box.
  useEffect(() => {
    if (!isOpen || !mounted) return;
    const frame = window.requestAnimationFrame(() => {
      panelRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [isOpen, mounted, pinId]);

  // Focus the title field when edit mode opens.
  useEffect(() => {
    if (!editing || !mounted) return;
    const frame = window.requestAnimationFrame(() => {
      editTitleRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [editing, mounted]);

  // Selecting a related drop swaps the content, so start reading from the top.
  useEffect(() => {
    if (!pinId) return;
    scrollRef.current?.scrollTo({ top: 0 });
  }, [pinId]);

  // Lock page scroll while the sheet is open, compensating for scrollbar width.
  useEffect(() => {
    if (!isOpen) return;
    const body = document.body;
    const previousOverflow = body.style.overflow;
    const previousPadding = body.style.paddingRight;
    const scrollbar = window.innerWidth - document.documentElement.clientWidth;

    body.style.overflow = "hidden";
    if (scrollbar > 0) {
      const current = Number.parseFloat(window.getComputedStyle(body).paddingRight) || 0;
      body.style.paddingRight = `${current + scrollbar}px`;
    }

    return () => {
      body.style.overflow = previousOverflow;
      body.style.paddingRight = previousPadding;
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      if (editing) {
        setEditDraft(null);
        return;
      }
      restoreFocusRef.current = true;
      setEditDraft(null);
      onCloseRef.current();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, editing]);

  if (!mounted || !pin) return null;

  const name = dropName(pin);
  const added = formatAdded(pin.createdAt);
  const initial = dropInitial(pin);
  const image = pin.image?.trim() ?? "";
  const faviconSrc = faviconFor(pin);
  const showImage = Boolean(image) && brokenImage !== image;
  const showFavicon = Boolean(faviconSrc) && brokenFavicon !== faviconSrc;
  const related = relatedPins(pins, pin.id, 6);
  const description = pin.description?.trim() ?? "";
  const selection = pin.selection?.trim() ?? "";
  const note = pin.note?.trim() ?? "";
  const readerText = pin.readerText?.trim() ?? "";
  const displayUrl = cleanUrl(pin.url);

  const editTitle = editing && editDraft ? editDraft.title : "";
  const editTags = editing && editDraft ? editDraft.tags : [];
  const editTagDraft = editing && editDraft ? editDraft.tagDraft : "";
  const editNote = editing && editDraft ? editDraft.note : "";

  const closeSheet = () => {
    setEditDraft(null);
    onClose();
  };

  const startEdit = () => {
    setEditDraft({
      pinId: pin.id,
      title: pin.title ?? "",
      tags: [...pin.tags],
      tagDraft: "",
      note: pin.note ?? "",
      saving: false,
    });
  };

  const cancelEdit = () => {
    if (saving) return;
    setEditDraft(null);
  };

  const toggleEdit = () => {
    if (editing) {
      cancelEdit();
      return;
    }
    startEdit();
  };

  const submitEdit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving || !editDraft) return;
    const targetId = pin.id;
    const payload: DropSheetUpdate = {
      title: editDraft.title.trim(),
      tags: mergeTagTokens(editDraft.tags, splitTagTokens(editDraft.tagDraft)),
      note: editDraft.note.trim(),
    };
    setEditDraft((current) => (current ? { ...current, saving: true } : current));
    try {
      await onUpdate?.(targetId, payload);
      setEditDraft(null);
    } finally {
      setEditDraft((current) =>
        current && current.pinId === targetId ? { ...current, saving: false } : current,
      );
    }
  };

  const handlePanelKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Tab" || !panelRef.current) return;
    const focusable = Array.from(
      panelRef.current.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), summary, [tabindex]:not([tabindex="-1"])',
      ),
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

  const selectRelated = (relatedPin: Pin) => {
    setEditDraft(null);
    onSelect(relatedPin);
  };

  return createPortal(
    <>
      <div className={styles.backdrop} onClick={closeSheet} aria-hidden="true" />

      <div
        ref={panelRef}
        className={styles.panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={handlePanelKeyDown}
      >
        <div className={styles.topbar}>
          <div className={styles.topMeta}>
            <a
              className={styles.sourceLink}
              href={pin.url}
              target="_blank"
              rel="noreferrer"
            >
              {displayUrl}
            </a>
            {added ? <span className={styles.date}>{added}</span> : null}
          </div>

          <button
            ref={closeRef}
            type="button"
            className={styles.close}
            onClick={closeSheet}
            aria-label="close drop"
          >
            <svg viewBox="0 0 16 16" width="14" height="14" fill="none" aria-hidden="true">
              <path d="M2 2l12 12M14 2L2 14" stroke="currentColor" strokeWidth="1.4" />
            </svg>
          </button>
        </div>

        <div ref={scrollRef} className={styles.scroll}>
          {showImage ? (
            <div className={styles.cover}>
              <img
                className={styles.coverImage}
                src={image}
                alt=""
                loading="eager"
                decoding="async"
                referrerPolicy="no-referrer"
                onError={() => setBrokenImage(image)}
              />
            </div>
          ) : null}

          <div className={styles.body}>
            <header className={styles.header}>
              <div className={styles.heading}>
                <h2 id={titleId} className={styles.title}>
                  <a
                    className={styles.titleLink}
                    href={pin.url}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <span className={styles.mark} aria-hidden="true">
                      {showFavicon ? (
                        <img
                          className={styles.favicon}
                          src={faviconSrc}
                          alt=""
                          width={28}
                          height={28}
                          loading="eager"
                          decoding="async"
                          referrerPolicy="no-referrer"
                          onError={() => setBrokenFavicon(faviconSrc)}
                        />
                      ) : (
                        <span className={styles.faviconFallback}>{initial}</span>
                      )}
                    </span>
                    <span className={styles.titleText}>{name}</span>
                  </a>
                </h2>
              </div>
              <a
                className={`wall-button wall-button--primary ${styles.open}`}
                href={pin.url}
                target="_blank"
                rel="noreferrer"
                aria-label={`open ${name} in a new tab`}
              >
                open link
                <span className={styles.openMark} aria-hidden="true">
                  ↗
                </span>
              </a>
            </header>

            {editing ? (
              <form className={styles.editForm} onSubmit={(event) => void submitEdit(event)}>
                <h3 className={styles.eyebrow}>edit drop</h3>

                <div className={styles.field}>
                  <label className={styles.label} htmlFor={editTitleId}>
                    title
                  </label>
                  <input
                    ref={editTitleRef}
                    id={editTitleId}
                    className={`wall-input ${styles.editInput}`}
                    type="text"
                    value={editTitle}
                    onChange={(event) =>
                      setEditDraft((current) =>
                        current ? { ...current, title: event.target.value } : current,
                      )
                    }
                    disabled={saving}
                    autoComplete="off"
                  />
                </div>

                <div className={styles.field}>
                  <label className={styles.label} htmlFor={editTagsId}>
                    tags
                  </label>
                  <TagInput
                    id={editTagsId}
                    value={editTags}
                    onChange={(nextTags) =>
                      setEditDraft((current) =>
                        current ? { ...current, tags: nextTags } : current,
                      )
                    }
                    draft={editTagDraft}
                    onDraftChange={(nextDraft) =>
                      setEditDraft((current) =>
                        current ? { ...current, tagDraft: nextDraft } : current,
                      )
                    }
                    placeholder="design, reading, later"
                    disabled={saving}
                  />
                  <p className={styles.editHint}>comma or enter to add</p>
                </div>

                <div className={styles.field}>
                  <label className={styles.label} htmlFor={editNoteId}>
                    note
                  </label>
                  <textarea
                    id={editNoteId}
                    className={`wall-textarea ${styles.editTextarea}`}
                    rows={3}
                    value={editNote}
                    onChange={(event) =>
                      setEditDraft((current) =>
                        current ? { ...current, note: event.target.value } : current,
                      )
                    }
                    disabled={saving}
                  />
                </div>

                <div className={styles.editActions}>
                  <button
                    type="button"
                    className={`wall-button wall-button--quiet ${styles.editCancel}`}
                    onClick={cancelEdit}
                    disabled={saving}
                  >
                    cancel
                  </button>
                  <button
                    type="submit"
                    className={`wall-button wall-button--primary ${styles.editSave}`}
                    disabled={saving}
                  >
                    {saving ? "saving…" : "save"}
                  </button>
                </div>
              </form>
            ) : null}

            {description ? (
              <section className={styles.section} aria-label="description">
                <p className={styles.description}>{description}</p>
              </section>
            ) : null}

            {selection ? (
              <section className={styles.section} aria-label="highlight">
                <h3 className={styles.eyebrow}>highlight</h3>
                <blockquote className={styles.quote}>{selection}</blockquote>
              </section>
            ) : null}

            {note ? (
              <section className={styles.section} aria-label="note">
                <h3 className={styles.eyebrow}>note</h3>
                <p className={styles.note}>{note}</p>
              </section>
            ) : null}

            {pin.tags.length ? (
              <section className={styles.section} aria-label="tags">
                <h3 className={styles.eyebrow}>tags</h3>
                <ul className={styles.chips}>
                  {pin.tags.map((tag) => (
                    <li key={tag} className={styles.chipItem}>
                      {onSelectTag ? (
                        <button
                          type="button"
                          className="wall-tag"
                          onClick={() => onSelectTag(tag)}
                          aria-label={`filter by ${tag}`}
                        >
                          <span className="wall-tag__hash" aria-hidden="true">
                            #
                          </span>
                          <span className="wall-tag__label">{tag}</span>
                        </button>
                      ) : (
                        <span className="wall-tag">
                          <span className="wall-tag__hash" aria-hidden="true">
                            #
                          </span>
                          <span className="wall-tag__label">{tag}</span>
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            {readerText ? (
              <section className={styles.section} aria-label="saved reading copy">
                <details className={styles.reader}>
                  <summary className={styles.readerSummary}>
                    <span className={styles.eyebrow}>saved reading copy</span>
                  </summary>
                  <div className={styles.readerBody}>{readerText}</div>
                </details>
              </section>
            ) : null}

            {related.length ? (
              <section className={styles.section} aria-label="related drops">
                <h3 className={styles.eyebrow}>related drops</h3>
                <div className={styles.relatedGrid}>
                  {related.map((relatedPin) => (
                    <DropCard
                      key={relatedPin.id}
                      pin={relatedPin}
                      variant="mini"
                      onOpen={selectRelated}
                    />
                  ))}
                </div>
              </section>
            ) : null}
          </div>
        </div>

        {editing ? null : (
          <div className={styles.footerBar}>
            <div className={styles.footerActions} role="group" aria-label="drop actions">
              <button
                type="button"
                className={`wall-button wall-button--sm ${styles.footerAction}`}
                onClick={toggleEdit}
                aria-expanded={editing}
              >
                edit
              </button>
              <button
                type="button"
                className={`wall-button wall-button--sm ${styles.footerAction}`}
                onClick={() => void onToggleUnread?.(pin)}
              >
                {pin.unread ? "mark read" : "mark unread"}
              </button>
              <button
                type="button"
                className={`wall-button wall-button--sm ${styles.footerAction}`}
                onClick={() => void onToggleArchive?.(pin)}
              >
                {pin.archived ? "unarchive" : "archive"}
              </button>
            </div>
            <button
              type="button"
              className={`wall-button wall-button--sm ${styles.footerAction} ${styles.footerDelete}`}
              onClick={() => {
                setEditDraft(null);
                void onDelete?.(pin);
              }}
            >
              delete
            </button>
          </div>
        )}
      </div>
    </>,
    document.body,
  );
};
