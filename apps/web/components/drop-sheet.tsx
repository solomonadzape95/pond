"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { createPortal } from "react-dom";
import { relatedPins, type Pin } from "@pinboard/core";
import {
  DROP_ACCENTS,
  DropCard,
  dropAccent,
  dropHue,
  dropInitial,
  dropName,
  dropSeed,
} from "./drop-card";
import styles from "./drop-sheet.module.css";

type DropSheetProps = {
  pin: Pin | null;
  pins: Pin[];
  onClose: () => void;
  onSelect: (pin: Pin) => void;
};

const subscribeToClient = () => () => {};
const getClientSnapshot = () => true;
const getServerSnapshot = () => false;

const formatAdded = (timestamp: number): string => {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
};

export const DropSheet = ({ pin, pins, onClose, onSelect }: DropSheetProps) => {
  const mounted = useSyncExternalStore(
    subscribeToClient,
    getClientSnapshot,
    getServerSnapshot,
  );
  const titleId = useId();
  const isOpen = pin !== null;
  const pinId = pin?.id ?? null;

  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  const [brokenImage, setBrokenImage] = useState<string | null>(null);
  const [brokenIcon, setBrokenIcon] = useState<string | null>(null);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  // Remember where focus came from, and put it back when the sheet closes.
  useEffect(() => {
    if (!isOpen) return;
    const active = document.activeElement;
    previousFocus.current = active instanceof HTMLElement ? active : null;

    return () => {
      const target = previousFocus.current;
      previousFocus.current = null;
      if (target?.isConnected) target.focus({ preventScroll: true });
    };
  }, [isOpen]);

  // Move focus into the panel on open and on in-place pin changes.
  useEffect(() => {
    if (!isOpen || !mounted) return;
    const frame = window.requestAnimationFrame(() => {
      closeRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [isOpen, mounted, pinId]);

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
      onCloseRef.current();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen]);

  if (!mounted || !pin) return null;

  const name = dropName(pin);
  const added = formatAdded(pin.createdAt);
  const hue = dropHue(pin);
  const accent = dropAccent(pin);
  const initial = dropInitial(pin);
  const image = pin.image?.trim() ?? "";
  const icon = pin.favicon?.trim() ?? "";
  const showImage = Boolean(image) && brokenImage !== image;
  const showIcon = Boolean(icon) && brokenIcon !== icon;
  const related = relatedPins(pins, pin.id, 6);
  const chipOffset = dropSeed(pin) % DROP_ACCENTS.length;

  const bannerStyle = {
    "--drop-hue": String(hue),
    "--drop-accent": accent,
  } as CSSProperties;

  const handlePanelKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Tab" || !panelRef.current) return;
    const focusable = Array.from(
      panelRef.current.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])',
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

  return createPortal(
    <>
      <div className={styles.backdrop} onClick={onClose} aria-hidden="true" />

      <div
        ref={panelRef}
        className={styles.panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onKeyDown={handlePanelKeyDown}
      >
        <button
          ref={closeRef}
          type="button"
          className={styles.close}
          onClick={onClose}
          aria-label="close drop"
        >
          <svg viewBox="0 0 16 16" width="14" height="14" fill="none" aria-hidden="true">
            <path d="M2 2l12 12M14 2L2 14" stroke="currentColor" strokeWidth="1.4" />
          </svg>
        </button>

        <div ref={scrollRef} className={styles.scroll}>
          <div className={styles.banner} style={bannerStyle}>
            {showImage ? (
              <img
                className={styles.bannerImage}
                src={image}
                alt=""
                loading="eager"
                decoding="async"
                referrerPolicy="no-referrer"
                onError={() => setBrokenImage(image)}
              />
            ) : (
              <div className={styles.bannerFallback} aria-hidden="true">
                {showIcon ? (
                  <img
                    className={styles.bannerFavicon}
                    src={icon}
                    alt=""
                    loading="eager"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    onError={() => setBrokenIcon(icon)}
                  />
                ) : (
                  <span className={styles.bannerInitial}>{initial}</span>
                )}
              </div>
            )}
            <span className={styles.bannerScrim} aria-hidden="true" />
            <span className={styles.bannerRule} aria-hidden="true" />
          </div>

          <div className={styles.body}>
            <header className={styles.header}>
              <h2 id={titleId} className={styles.title}>
                {name}
              </h2>
              <div className={styles.meta}>
                {added ? <span className={styles.date}>added {added}</span> : null}
                <a
                  className={styles.open}
                  href={pin.url}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={`open ${name} in a new tab`}
                >
                  open
                  <span className={styles.openMark} aria-hidden="true">
                    ↗
                  </span>
                </a>
              </div>
            </header>

            {pin.tags.length ? (
              <section className={styles.section} aria-label="words">
                <h3 className={styles.eyebrow}>words</h3>
                <ul className={styles.chips}>
                  {pin.tags.map((tag, index) => (
                    <li key={tag} className={styles.chipItem}>
                      <span
                        className={styles.chip}
                        style={
                          {
                            "--chip":
                              DROP_ACCENTS[(chipOffset + index) % DROP_ACCENTS.length],
                          } as CSSProperties
                        }
                      >
                        {tag}
                      </span>
                    </li>
                  ))}
                </ul>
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
                      onOpen={onSelect}
                    />
                  ))}
                </div>
              </section>
            ) : null}
          </div>
        </div>
      </div>
    </>,
    document.body,
  );
};
