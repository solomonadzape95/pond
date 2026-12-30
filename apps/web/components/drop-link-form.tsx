"use client";

import { matchAutoTagRules } from "@pinboard/core";
import { Loader2 } from "lucide-react";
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
import styles from "./drop-link-form.module.css";

export type DropLinkInput = {
  url: string;
  title?: string;
  note?: string;
  tags?: string[];
  unread?: boolean;
};

export type DropLinkFormProps = {
  open: boolean;
  onClose: () => void;
  onSubmit: (input: DropLinkInput) => Promise<void> | void;
  busy?: boolean;
  error?: string | null;
  initialUrl?: string;
  initialTitle?: string;
  initialNote?: string;
  autoTagRules?: string;
};

const subscribeToClient = () => () => {};
const getClientSnapshot = () => true;
const getServerSnapshot = () => false;

const focusableSelector =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const urlError = (value: string): string | null => {
  const trimmed = value.trim();
  if (!trimmed) return "Paste a link to save.";

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return "Enter a full http or https link.";
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return "Only http and https links can be saved.";
  }
  if (!parsed.hostname) return "Enter a full http or https link.";

  return null;
};

const parseTags = (value: string): string[] => {
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const part of value.split(",")) {
    const tag = part.trim().toLowerCase().replace(/\s+/g, " ");
    if (!tag || seen.has(tag)) continue;
    seen.add(tag);
    tags.push(tag);
  }
  return tags;
};

type PanelProps = Omit<DropLinkFormProps, "open">;

const DropLinkPanel = ({
  onClose,
  onSubmit,
  busy = false,
  error = null,
  initialUrl = "",
  initialTitle = "",
  initialNote = "",
  autoTagRules = "",
}: PanelProps) => {
  const headingId = useId();
  const urlId = useId();
  const titleFieldId = useId();
  const tagsId = useId();
  const unreadId = useId();
  const noteId = useId();
  const hintId = useId();
  const urlErrorId = useId();
  const formErrorId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const urlRef = useRef<HTMLInputElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);

  const [url, setUrl] = useState(initialUrl);
  const [title, setTitle] = useState(initialTitle);
  const [tags, setTags] = useState("");
  const [unread, setUnread] = useState(false);
  const [note, setNote] = useState(initialNote);
  const [urlMessage, setUrlMessage] = useState<string | null>(null);
  const [submitMessage, setSubmitMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const pending = busy || submitting;
  const shownError = error ?? submitMessage;
  const autoTags = url.trim() ? matchAutoTagRules(autoTagRules ?? "", url.trim()) : [];

  // Mounted only while open: remember the opener, lock the page, focus the
  // link field, and restore everything on close.
  useEffect(() => {
    const active = document.activeElement;
    previousFocus.current = active instanceof HTMLElement ? active : null;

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
      if (urlRef.current && !urlRef.current.disabled) {
        urlRef.current.focus({ preventScroll: true });
      } else {
        titleRef.current?.focus({ preventScroll: true });
      }
    });

    return () => {
      window.cancelAnimationFrame(frame);
      body.style.overflow = previousOverflow;
      body.style.paddingRight = previousPadding;

      const target = previousFocus.current;
      previousFocus.current = null;
      if (target?.isConnected) target.focus({ preventScroll: true });
    };
  }, []);

  const close = () => {
    if (pending) return;
    onClose();
  };

  const handlePanelKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      if (!pending) {
        event.preventDefault();
        onClose();
      }
      return;
    }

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

    if (!focusable.includes(active as HTMLElement)) {
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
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

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending) return;

    setSubmitMessage(null);
    const invalid = urlError(url);
    if (invalid) {
      setUrlMessage(invalid);
      urlRef.current?.focus();
      return;
    }

    setUrlMessage(null);

    const input: DropLinkInput = { url: url.trim() };
    const trimmedTitle = title.trim();
    const trimmedNote = note.trim();
    const parsedTags = parseTags(tags);
    if (trimmedTitle) input.title = trimmedTitle;
    if (trimmedNote) input.note = trimmedNote;
    if (parsedTags.length) input.tags = parsedTags;
    if (unread) input.unread = true;

    setSubmitting(true);
    try {
      await onSubmit(input);
      onClose();
    } catch {
      setSubmitMessage("Could not save this drop. Try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className={styles.layer}>
      <div className={styles.backdrop} onClick={close} aria-hidden="true" />

      <div
        ref={panelRef}
        className={styles.panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        onKeyDown={handlePanelKeyDown}
      >
        <span className={styles.eyebrow}>save</span>
        <h2 id={headingId} ref={titleRef} className={styles.title} tabIndex={-1}>
          save a link
        </h2>
        <p className={styles.description}>
          Paste a link to keep it. Add a title or note if you like.
        </p>

        {shownError ? (
          <p id={formErrorId} className={styles.error} role="alert">
            {shownError}
          </p>
        ) : null}

        <form className={styles.form} onSubmit={(event) => void submit(event)} noValidate>
          <div className={styles.field}>
            <div className={styles.labelRow}>
              <label className={styles.label} htmlFor={urlId}>
                link
              </label>
              <span className={styles.required}>required</span>
            </div>
            <input
              ref={urlRef}
              id={urlId}
              className="wall-input"
              name="url"
              type="url"
              inputMode="url"
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              placeholder="https://example.com/article"
              value={url}
              onChange={(event) => {
                setUrl(event.target.value);
                if (urlMessage) setUrlMessage(null);
              }}
              aria-invalid={urlMessage ? true : undefined}
              aria-describedby={`${hintId}${urlMessage ? ` ${urlErrorId}` : ""}`}
              disabled={pending}
            />
            <p id={hintId} className={styles.hint}>
              http or https only.
            </p>
            {urlMessage ? (
              <p id={urlErrorId} className={styles.fieldError} role="alert">
                {urlMessage}
              </p>
            ) : null}
            {autoTags.length ? (
              <div className={styles.autoTags} aria-live="polite">
                <span className={styles.autoLabel}>auto tags</span>
                <ul className={styles.autoChips}>
                  {autoTags.map((tag) => (
                    <li key={tag} className={styles.autoChip}>
                      {tag}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>

          <div className={styles.field}>
            <div className={styles.labelRow}>
              <label className={styles.label} htmlFor={titleFieldId}>
                title
              </label>
              <span className={styles.optional}>optional</span>
            </div>
            <input
              id={titleFieldId}
              className="wall-input"
              name="title"
              type="text"
              autoComplete="off"
              placeholder="what it is"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              disabled={pending}
            />
          </div>

          <div className={styles.field}>
            <div className={styles.labelRow}>
              <label className={styles.label} htmlFor={tagsId}>
                tags
              </label>
              <span className={styles.optional}>optional</span>
            </div>
            <input
              id={tagsId}
              className="wall-input"
              name="tags"
              type="text"
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              placeholder="design, reading, later"
              value={tags}
              onChange={(event) => setTags(event.target.value)}
              disabled={pending}
            />
            <p className={styles.hint}>comma separated.</p>
          </div>

          <label className={styles.check} htmlFor={unreadId}>
            <input
              id={unreadId}
              className={styles.checkInput}
              name="unread"
              type="checkbox"
              checked={unread}
              onChange={(event) => setUnread(event.target.checked)}
              disabled={pending}
            />
            <span>mark as unread (read later)</span>
          </label>

          <div className={styles.field}>
            <div className={styles.labelRow}>
              <label className={styles.label} htmlFor={noteId}>
                note
              </label>
              <span className={styles.optional}>optional</span>
            </div>
            <textarea
              id={noteId}
              className="wall-textarea"
              name="note"
              rows={3}
              placeholder="why it matters"
              value={note}
              onChange={(event) => setNote(event.target.value)}
              disabled={pending}
            />
          </div>

          <p className={styles.notice}>
            The page itself isn&apos;t fetched, so it may not have a preview.
          </p>

          <div className={styles.footer}>
            <button
              type="button"
              className={`wall-button ${styles.cancel}`}
              onClick={close}
              disabled={pending}
            >
              cancel
            </button>
            <button
              type="submit"
              className={`wall-button wall-button--primary ${styles.submit}`}
              disabled={pending}
            >
              {pending ? <Loader2 size={13} className="spin" aria-hidden="true" /> : null}
              {submitting ? "saving…" : busy ? "working…" : "save drop"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export const DropLinkForm = ({
  open,
  onClose,
  onSubmit,
  busy = false,
  error = null,
  initialUrl = "",
  initialTitle = "",
  initialNote = "",
  autoTagRules = "",
}: DropLinkFormProps) => {
  const mounted = useSyncExternalStore(
    subscribeToClient,
    getClientSnapshot,
    getServerSnapshot,
  );

  if (!open || !mounted) return null;

  return createPortal(
    <DropLinkPanel
      onClose={onClose}
      onSubmit={onSubmit}
      busy={busy}
      error={error}
      initialUrl={initialUrl}
      initialTitle={initialTitle}
      initialNote={initialNote}
      autoTagRules={autoTagRules}
    />,
    document.body,
  );
};

export default DropLinkForm;
