"use client";

import { X } from "lucide-react";
import {
  useEffect,
  useId,
  useRef,
  useSyncExternalStore,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { createPortal } from "react-dom";
import { GetExtension } from "./get-extension";
import styles from "./extension-dialog.module.css";

export type ExtensionDialogProps = {
  open: boolean;
  onClose: () => void;
};

const subscribeToClient = () => () => {};
const getClientSnapshot = () => true;
const getServerSnapshot = () => false;

const focusableSelector =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

type PanelProps = {
  onClose: () => void;
};

const ExtensionDialogPanel = ({ onClose }: PanelProps) => {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  const restoreFocusRef = useRef(false);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  // Mounted only while open: remember the opener, lock page scroll, and focus
  // the panel (which carries no outline). Only a keyboard dismissal returns
  // focus to the opener, so pointer closes never flash a focus ring.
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
      panelRef.current?.focus({ preventScroll: true });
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
        <div className={styles.topbar}>
          <h2 id={titleId} className={styles.title}>
            browser extension
          </h2>
          <button
            type="button"
            className={styles.close}
            onClick={closeWithPointer}
            aria-label="close browser extension"
          >
            <X size={15} strokeWidth={1.6} aria-hidden="true" />
          </button>
        </div>

        <div className={styles.body}>
          <p className={styles.copy}>
            Save any page from your toolbar. Works with this pond, even without an account.
          </p>
          <GetExtension variant="list" helpDefaultOpen />
        </div>
      </div>
    </div>
  );
};

export const ExtensionDialog = ({ open, onClose }: ExtensionDialogProps) => {
  const mounted = useSyncExternalStore(
    subscribeToClient,
    getClientSnapshot,
    getServerSnapshot,
  );

  if (!open || !mounted) return null;

  return createPortal(<ExtensionDialogPanel onClose={onClose} />, document.body);
};

export default ExtensionDialog;
