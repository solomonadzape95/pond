"use client";

import { Loader2 } from "lucide-react";
import {
  useEffect,
  useId,
  useRef,
  useSyncExternalStore,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { createPortal } from "react-dom";
import styles from "./local-merge-dialog.module.css";

export type MergeChoice = "upgrade" | "merge" | "separate";

export type LocalMergeDialogProps = {
  mode: "upgrade" | "merge";
  localName: string;
  localCount: number;
  remoteName?: string;
  remoteCount?: number;
  busy?: boolean;
  error?: string | null;
  onChoice: (choice: MergeChoice) => void;
  onCancel?: () => void;
};

const subscribeToClient = () => () => {};
const getClientSnapshot = () => true;
const getServerSnapshot = () => false;

const focusableSelector =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const dropCount = (count: number): string => `${count} ${count === 1 ? "drop" : "drops"}`;

export const LocalMergeDialog = ({
  mode,
  localName,
  localCount,
  remoteName,
  remoteCount,
  busy = false,
  error = null,
  onChoice,
  onCancel,
}: LocalMergeDialogProps) => {
  const mounted = useSyncExternalStore(
    subscribeToClient,
    getClientSnapshot,
    getServerSnapshot,
  );
  const titleId = useId();
  const descriptionId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const primaryRef = useRef<HTMLButtonElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);

  const localLabel = localName.trim() || "this local pond";
  const remoteLabel = remoteName?.trim() || "your account pond";
  const upgrade = mode === "upgrade";

  // Mounted dialogs remember the opener, lock the page, and restore focus.
  useEffect(() => {
    if (!mounted) return;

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
      if (primaryRef.current && !primaryRef.current.disabled) {
        primaryRef.current.focus({ preventScroll: true });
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
  }, [mounted]);

  const cancel = () => {
    if (busy) return;
    onCancel?.();
  };

  const choose = (choice: MergeChoice) => {
    if (busy) return;
    onChoice(choice);
  };

  const handlePanelKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      if (!busy && onCancel) {
        event.preventDefault();
        onCancel();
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

  if (!mounted) return null;

  return createPortal(
    <div className={styles.layer}>
      <div
        className={styles.backdrop}
        onClick={cancel}
        aria-hidden="true"
      />

      <div
        ref={panelRef}
        className={styles.panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        onKeyDown={handlePanelKeyDown}
      >
        <span className={styles.eyebrow}>{upgrade ? "account found" : "two ponds"}</span>
        <h2 id={titleId} ref={titleRef} className={styles.title} tabIndex={-1}>
          {upgrade ? "sync this local pond?" : "choose which pond syncs"}
        </h2>
        <p id={descriptionId} className={styles.description}>
          {upgrade
            ? "This account does not have a synced pond yet. Choose what happens to the local pond saved on this device."
            : "This account already has a synced pond. Choose what happens to the local drops saved on this device."}
        </p>

        <div className={styles.context}>
          <div className={styles.contextRow}>
            <span className={styles.contextMain}>
              <span className={styles.contextLabel}>this device</span>
              <span className={styles.contextName}>{localLabel}</span>
            </span>
            <span className={`${styles.badge} ${styles.badgeLocal}`}>local</span>
            <span className={styles.count}>{dropCount(localCount)}</span>
          </div>

          {upgrade ? (
            <p className={styles.contextNote}>This account has no synced pond yet.</p>
          ) : (
            <div className={styles.contextRow}>
              <span className={styles.contextMain}>
                <span className={styles.contextLabel}>account</span>
                <span className={styles.contextName}>{remoteLabel}</span>
              </span>
              <span className={`${styles.badge} ${styles.badgeSynced}`}>synced</span>
              {typeof remoteCount === "number" ? (
                <span className={styles.count}>{dropCount(remoteCount)}</span>
              ) : null}
            </div>
          )}
        </div>

        <div className={styles.choices}>
          <button
            ref={primaryRef}
            type="button"
            className={`${styles.choice} ${styles.choicePrimary}`}
            onClick={() => choose(upgrade ? "upgrade" : "merge")}
            disabled={busy}
          >
            <span className={styles.choiceIndex} aria-hidden="true">
              01
            </span>
            <span className={styles.choiceCopy}>
              <span className={styles.choiceTitle}>
                {upgrade ? "use this local pond" : `merge into ${remoteLabel}`}
              </span>
              <span className={styles.choiceText}>
                {upgrade
                  ? "Upgrade it in place: the name and drops stay, and it becomes the pond this account syncs."
                  : `Copy ${dropCount(localCount)} into the account pond. Newer drops win, duplicate links are skipped, and this local pond is archived after the merge.`}
              </span>
            </span>
            <span className={styles.choiceArrow} aria-hidden="true">
              →
            </span>
          </button>

          <button
            type="button"
            className={styles.choice}
            onClick={() => choose("separate")}
            disabled={busy}
          >
            <span className={styles.choiceIndex} aria-hidden="true">
              02
            </span>
            <span className={styles.choiceCopy}>
              <span className={styles.choiceTitle}>
                {upgrade ? "create a separate synced pond" : "keep this local pond separate"}
              </span>
              <span className={styles.choiceText}>
                {upgrade
                  ? "Start a new synced pond for the account and keep this local pond on this device."
                  : `Leave this pond on this device and use ${remoteLabel} for sync. You can merge it later.`}
              </span>
            </span>
            <span className={styles.choiceArrow} aria-hidden="true">
              →
            </span>
          </button>
        </div>

        {error ? (
          <p className={styles.error} role="alert">
            {error}
          </p>
        ) : null}

        <div className={styles.footer}>
          {busy ? (
            <span className={styles.busy} role="status">
              <Loader2 size={13} className="spin" aria-hidden="true" />
              working…
            </span>
          ) : (
            <span />
          )}
          {onCancel ? (
            <button
              type="button"
              className={`wall-button ${styles.cancel}`}
              onClick={cancel}
              disabled={busy}
            >
              cancel
            </button>
          ) : null}
        </div>
      </div>
    </div>,
    document.body,
  );
};

export default LocalMergeDialog;
