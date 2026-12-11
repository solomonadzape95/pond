"use client";

import { Copy, Download } from "lucide-react";
import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { createPortal } from "react-dom";
import { AnimatedIcon } from "./animated-icon";
import styles from "./recovery-code-dialog.module.css";

export type RecoveryCodeDialogProps = {
  code: string;
  open: boolean;
  onDone: () => void;
};

const subscribeToClient = () => () => {};
const getClientSnapshot = () => true;
const getServerSnapshot = () => false;

const RECOVERY_FILE = (code: string): string =>
  [
    "pond recovery code",
    "==================",
    "",
    code,
    "",
    "This is the only recovery key for this pond.",
    "Your account login does not decrypt the pond. Use this code to unlock it on a new device.",
    "It was shown once. If you lose this code and your passkeys, the pond cannot be recovered.",
    "",
  ].join("\n");

const focusableSelector =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

type PanelProps = {
  code: string;
  onDone: () => void;
};

const RecoveryCodePanel = ({ code, onDone }: PanelProps) => {
  const titleId = useId();
  const descriptionId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  const [acknowledged, setAcknowledged] = useState(false);
  const [copied, setCopied] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  // Mounted only while open: remember the opener, lock the page, focus the
  // title, and restore everything on close.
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
      titleRef.current?.focus({ preventScroll: true });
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

  const copyCode = async () => {
    setActionError(null);
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setActionError("Could not copy. Select the code and copy it by hand.");
    }
  };

  const downloadCode = () => {
    setActionError(null);
    try {
      const blob = new Blob([RECOVERY_FILE(code)], { type: "text/plain;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "pinboard-recovery-code.txt";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setActionError("Could not download the code. Copy it instead.");
    }
  };

  const handlePanelKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    // The code is shown once, so this dialog never dismisses without an
    // explicit acknowledgement.
    if (event.key === "Escape") {
      event.preventDefault();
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

  const finish = () => {
    if (!acknowledged) return;
    onDone();
  };

  return (
    <div className={styles.layer}>
      <div className={styles.backdrop} aria-hidden="true" />

      <div
        ref={panelRef}
        className={styles.panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        onKeyDown={handlePanelKeyDown}
      >
        <span className={styles.eyebrow}>recovery key</span>
        <h2 id={titleId} ref={titleRef} className={styles.title} tabIndex={-1}>
          save your recovery code
        </h2>
        <p id={descriptionId} className={styles.description}>
          This is the only recovery key for the pond. Your account login does not decrypt the
          pond, so you will need this code (or a passkey) to open it on a new device.
        </p>

        <div className={styles.codeWrap}>
          <code className={styles.code}>{code}</code>
        </div>

        <div className={styles.actions}>
          <button
            type="button"
            className={`wall-button ${styles.action}`}
            onClick={() => void copyCode()}
            aria-label={copied ? "Recovery code copied" : "Copy recovery code"}
          >
            {copied ? (
              <AnimatedIcon name="check" size={16} play="once" />
            ) : (
              <Copy size={13} strokeWidth={1.6} aria-hidden="true" />
            )}
            {copied ? "copied" : "copy"}
          </button>
          <button
            type="button"
            className={`wall-button ${styles.action}`}
            onClick={downloadCode}
            aria-label="Download recovery code as a text file"
          >
            <Download size={13} strokeWidth={1.6} aria-hidden="true" />
            download
          </button>
          <span className="sr-only" role="status">
            {copied ? "Recovery code copied to the clipboard." : ""}
          </span>
        </div>

        {actionError ? (
          <p className={styles.error} role="alert">
            {actionError}
          </p>
        ) : null}

        <ul className={styles.facts}>
          <li>It is shown once. We cannot show it to you again.</li>
          <li>Account sign-in restores access to the account, not the pond key.</li>
          <li>Lose this code and your passkeys, and the pond cannot be recovered.</li>
        </ul>

        <label className={styles.acknowledge}>
          <input
            className={styles.checkbox}
            type="checkbox"
            checked={acknowledged}
            onChange={(event) => setAcknowledged(event.target.checked)}
          />
          <span>I have saved this code somewhere safe.</span>
        </label>

        <div className={styles.footer}>
          <button
            type="button"
            className={`wall-button wall-button--primary ${styles.done}`}
            onClick={finish}
            disabled={!acknowledged}
          >
            done
          </button>
        </div>
      </div>
    </div>
  );
};

export const RecoveryCodeDialog = ({ code, open, onDone }: RecoveryCodeDialogProps) => {
  const mounted = useSyncExternalStore(
    subscribeToClient,
    getClientSnapshot,
    getServerSnapshot,
  );

  if (!open || !mounted) return null;

  return createPortal(
    <RecoveryCodePanel key={code} code={code} onDone={onDone} />,
    document.body,
  );
};

export default RecoveryCodeDialog;
