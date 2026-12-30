"use client";

import { detectAndParseBookmarks, exportNetscapeHtml, type ImportedBookmark, type Pin } from "@pinboard/core";
import { useState, type ChangeEvent } from "react";
import { Clickon } from "./icon";
import styles from "./import-export-section.module.css";

type ImportExportSectionProps = {
  pins: Pin[];
  onExportJson: () => void;
  onImportBookmarks?: (bookmarks: ImportedBookmark[]) => Promise<{ added: number; skipped: number }>;
};

type StatusTone = "busy" | "ok" | "error";

type ImportStatus = {
  tone: StatusTone;
  message: string;
};

const dateStamp = (date = new Date()): string => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

const downloadFile = (content: string, filename: string, type: string) => {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = "noopener";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
};

export const ImportExportSection = ({
  pins,
  onExportJson,
  onImportBookmarks,
}: ImportExportSectionProps) => {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<ImportStatus | null>(null);

  const importFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;

    if (!onImportBookmarks) {
      setStatus({ tone: "error", message: "Importing isn't available right now." });
      return;
    }

    setBusy(true);
    setStatus({ tone: "busy", message: "Reading bookmarks…" });
    try {
      const content = await file.text();
      const { bookmarks } = detectAndParseBookmarks(content, file.name);
      if (bookmarks.length === 0) {
        setStatus({ tone: "error", message: `No bookmarks found in ${file.name}.` });
        return;
      }
      const result = await onImportBookmarks(bookmarks);
      setStatus({
        tone: "ok",
        message: `Imported ${result.added} drops (${result.skipped} duplicates skipped).`,
      });
    } catch (cause) {
      setStatus({
        tone: "error",
        message: cause instanceof Error ? cause.message : "Couldn't import that file.",
      });
    } finally {
      setBusy(false);
    }
  };

  const exportHtml = () => {
    downloadFile(
      exportNetscapeHtml(pins),
      `pond-bookmarks-${dateStamp()}.html`,
      "text/html;charset=utf-8",
    );
  };

  const statusClass =
    status?.tone === "busy"
      ? styles.statusBusy
      : status?.tone === "ok"
        ? styles.statusOk
        : styles.statusError;

  return (
    <div className={styles.root}>
      <div className={styles.group}>
        <span className={styles.label}>import</span>
        <p className={styles.hint}>
          Bring in bookmarks from Chrome, Firefox, Safari, Linkding, Pinboard, Raindrop or Pocket
          (HTML), or a Pond JSON export.
        </p>
        <div className={styles.actions}>
          <label
            className={`wall-button ${styles.fileButton}`}
            data-disabled={busy ? "true" : "false"}
          >
            <Clickon name="add-file" size={14} />
            import bookmarks
            <input
              className="sr-only"
              type="file"
              accept=".html,.htm,.json"
              onChange={(event) => void importFile(event)}
              disabled={busy}
              aria-label="import bookmarks from an HTML or JSON file"
            />
          </label>
        </div>
        {status ? (
          <p
            className={`${styles.status} ${statusClass}`}
            role={status.tone === "error" ? "alert" : "status"}
            aria-live="polite"
          >
            <span className={styles.statusDot} aria-hidden="true" />
            {status.message}
          </p>
        ) : null}
      </div>

      <div className={styles.group}>
        <span className={styles.label}>export</span>
        <p className={styles.hint}>
          Download a plain copy of this device&apos;s drops, or a bookmarks file that opens in any
          browser.
        </p>
        <div className={styles.actions}>
          <button type="button" className="wall-button" onClick={onExportJson}>
            <Clickon name="download" size={13} />
            export json
          </button>
          <button type="button" className="wall-button" onClick={exportHtml}>
            <Clickon name="download" size={13} />
            export bookmarks html
          </button>
        </div>
        <p className={styles.footnote}>
          Exports contain no sync code, recovery code, or encryption keys.
        </p>
      </div>
    </div>
  );
};
