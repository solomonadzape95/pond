"use client";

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
import { AnimatedIcon } from "./animated-icon";
import styles from "./recovery-unlock-dialog.module.css";

export type RecoveryUnlockDialogProps = {
  open: boolean;
  pondName?: string;
  busy?: boolean;
  error?: string | null;
  onSubmit: (code: string) => Promise<void> | void;
  /** Shown when the pond has a passkey wrap this browser may be able to use. */
  onPasskey?: () => Promise<void>;
  onCancel?: () => void;
};

const subscribeToClient = () => () => {};
const getClientSnapshot = () => true;
const getServerSnapshot = () => false;

const focusableSelector =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

type PanelProps = Omit<RecoveryUnlockDialogProps, "open">;

const RecoveryUnlockPanel = ({
  pondName,
  busy = false,
  error = null,
  onSubmit,
  onPasskey,
  onCancel,
}: PanelProps) => {
  const titleId = useId();
  const descriptionId = useId();
  const codeId = useId();
  const codeErrorId = useId();
  const hintId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const codeRef = useRef<HTMLTextAreaElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  const restoreFocusRef = useRef(false);

  const [code, setCode] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [usingPasskey, setUsingPasskey] = useState(false);

  const pending = busy || submitting || usingPasskey;
  const shownError = error ?? localError;
  const label = pondName?.trim() || "this pond";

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
      codeRef.current?.focus({ preventScroll: true });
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

  const cancel = () => {
    if (pending) return;
    onCancel?.();
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending) return;

    const trimmed = code.trim();
    if (!trimmed) {
      setLocalError("Enter the recovery code for this pond.");
      codeRef.current?.focus();
      return;
    }

    setLocalError(null);
    setSubmitting(true);
    try {
      await onSubmit(trimmed);
    } catch (cause) {
      setLocalError(
        cause instanceof Error && cause.message
          ? cause.message
          : "That recovery code did not unlock this pond.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const passkey = async () => {
    if (pending || !onPasskey) return;
    setLocalError(null);
    setUsingPasskey(true);
    try {
      await onPasskey();
    } catch (cause) {
      setLocalError(
        cause instanceof Error && cause.message
          ? `${cause.message} You can still use the recovery code.`
          : "The passkey did not unlock this pond. Use the recovery code instead.",
      );
    } finally {
      setUsingPasskey(false);
    }
  };

  const handlePanelKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      if (!pending && onCancel) {
        event.preventDefault();
        restoreFocusRef.current = true;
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

  return (
    <div className={styles.layer}>
      <div className={styles.backdrop} onClick={cancel} aria-hidden="true" />

      <div
        ref={panelRef}
        className={styles.panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        tabIndex={-1}
        onKeyDown={handlePanelKeyDown}
      >
        <span className={styles.eyebrow}>
          <AnimatedIcon name="lock" size={16} play="once" />
          locked
        </span>
        <h2 id={titleId} ref={titleRef} className={styles.title} tabIndex={-1}>
          unlock {label}
        </h2>
        <p id={descriptionId} className={styles.description}>
          Enter the recovery code you saved when you set up sync. It&apos;s checked in this browser and never sent anywhere.
        </p>

        {onPasskey ? (
          <div className={styles.passkey}>
            <button
              type="button"
              className="wall-button"
              onClick={() => void passkey()}
              disabled={pending}
            >
              {usingPasskey ? (
                <Loader2 size={13} className="spin" aria-hidden="true" />
              ) : (
                <AnimatedIcon name="lock" size={18} />
              )}
              {usingPasskey ? "waiting for passkey…" : "unlock with a passkey"}
            </button>
            <span className={styles.hint}>or enter the recovery code below.</span>
          </div>
        ) : null}

        <form className={styles.form} onSubmit={(event) => void submit(event)} noValidate>
          <div className={styles.field}>
            <label className={styles.label} htmlFor={codeId}>
              recovery code
            </label>
            <textarea
              ref={codeRef}
              id={codeId}
              className="wall-textarea"
              name="recoveryCode"
              rows={2}
              value={code}
              onChange={(event) => {
                setCode(event.target.value);
                if (localError) setLocalError(null);
              }}
              placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
              spellCheck={false}
              autoComplete="off"
              autoCapitalize="off"
              aria-invalid={shownError ? true : undefined}
              aria-describedby={`${hintId}${shownError ? ` ${codeErrorId}` : ""}`}
              disabled={pending}
            />
            <p id={hintId} className={styles.hint}>
              Not your password. It&apos;s eight groups of four letters and numbers.
            </p>
            {shownError ? (
              <p id={codeErrorId} className={styles.error} role="alert">
                {shownError}
              </p>
            ) : null}
          </div>

          <div className={styles.footer}>
            {onCancel ? (
              <button
                type="button"
                className={`wall-button ${styles.cancel}`}
                onClick={cancel}
                disabled={pending}
              >
                not now
              </button>
            ) : (
              <span />
            )}
            <button
              type="submit"
              className={`wall-button wall-button--primary ${styles.submit}`}
              disabled={pending || !code.trim()}
            >
              {pending ? <Loader2 size={13} className="spin" aria-hidden="true" /> : null}
              {pending ? "unlocking…" : "unlock pond"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export const RecoveryUnlockDialog = ({
  open,
  ...props
}: RecoveryUnlockDialogProps) => {
  const mounted = useSyncExternalStore(
    subscribeToClient,
    getClientSnapshot,
    getServerSnapshot,
  );

  if (!open || !mounted) return null;

  return createPortal(<RecoveryUnlockPanel {...props} />, document.body);
};

export default RecoveryUnlockDialog;
