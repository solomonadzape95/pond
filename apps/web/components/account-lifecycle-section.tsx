"use client";

import { Loader2, Trash2 } from "lucide-react";
import { useState } from "react";
import { ApiError } from "@/lib/client/api";
import { Clickon } from "./icon";
import styles from "./profile-settings.module.css";

type AccountLifecycleSectionProps = {
  index: string;
  headingId: string;
  email: string;
  onExportAccount: () => Promise<void>;
  onDeleteAccount: () => Promise<void>;
};

const CONFIRM_WORD = "delete";

/** Account export and deletion. Deletion needs the word typed to confirm. */
export const AccountLifecycleSection = ({
  index,
  headingId,
  email,
  onExportAccount,
  onDeleteAccount,
}: AccountLifecycleSectionProps) => {
  const [exporting, setExporting] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [typed, setTyped] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const runExport = async () => {
    setExporting(true);
    try {
      await onExportAccount();
    } finally {
      setExporting(false);
    }
  };

  const runDelete = async () => {
    if (typed.trim().toLowerCase() !== CONFIRM_WORD) return;
    setDeleting(true);
    setError(null);
    try {
      await onDeleteAccount();
    } catch (cause) {
      setError(
        cause instanceof ApiError && cause.status === 429
          ? "Too many attempts. Try again later."
          : "Could not delete the account. Nothing was changed on this device.",
      );
      setDeleting(false);
    }
  };

  return (
    <section className={styles.section} aria-labelledby={headingId}>
      <header className={styles.sectionHead}>
        <span className={styles.index} aria-hidden="true">
          {index}
        </span>
        <h2 className={styles.title} id={headingId}>
          account
        </h2>
      </header>

      <p className={styles.note}>
        The account export holds your account details, device list, wrapped keys, and every
        record as ciphertext. It is useless without your recovery code, which is not included.
      </p>

      <div className={styles.actions}>
        <button
          type="button"
          className="wall-button"
          onClick={() => void runExport()}
          disabled={exporting}
        >
          {exporting ? <Loader2 size={15} className="spin" /> : <Clickon name="download" size={13} />}
          export account data
        </button>
        {!confirming ? (
          <button type="button" className="wall-button" onClick={() => setConfirming(true)}>
            <Trash2 size={15} strokeWidth={1.5} />
            delete account
          </button>
        ) : null}
      </div>

      {confirming ? (
        <>
          <p className={styles.note}>
            This deletes {email}, the synced pond, its history, wrapped keys, and every connected
            device from the server. It cannot be undone. Drops cached in this browser stay here as
            a local pond.
          </p>
          <div className={styles.confirmField}>
            <label htmlFor={`${headingId}-confirm`} className={styles.note}>
              Type <strong>{CONFIRM_WORD}</strong> to confirm.
            </label>
            <input
              id={`${headingId}-confirm`}
              className={styles.confirmInput}
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
              autoComplete="off"
              spellCheck={false}
            />
            <button
              type="button"
              className={styles.dangerButton}
              onClick={() => void runDelete()}
              disabled={deleting || typed.trim().toLowerCase() !== CONFIRM_WORD}
            >
              {deleting ? <Loader2 size={13} className="spin" /> : null}
              delete forever
            </button>
            <button
              type="button"
              className={styles.inlineButton}
              onClick={() => {
                setConfirming(false);
                setTyped("");
                setError(null);
              }}
              disabled={deleting}
            >
              keep my account
            </button>
          </div>
        </>
      ) : null}

      {error ? (
        <p className={styles.errorNote} role="alert">
          {error}
        </p>
      ) : null}
    </section>
  );
};
