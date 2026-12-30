"use client";

import { tagCounts, type Pin } from "@pinboard/core";
import { useId, useMemo, useState, type FormEvent } from "react";
import styles from "./tag-manager-section.module.css";

type TagManagerSectionProps = {
  pins: Pin[];
  onRenameTag?: (fromTag: string, toTag: string) => Promise<number>;
  onDeleteTag?: (tag: string) => Promise<number>;
  onSelectTag?: (tag: string) => void;
};

type SortMode = "most" | "least" | "az" | "za";

const SORT_LABELS: Record<SortMode, string> = {
  most: "most used",
  least: "least used",
  az: "a–z",
  za: "z–a",
};

const INITIAL_VISIBLE = 40;

const dropLabel = (count: number): string => `${count} ${count === 1 ? "drop" : "drops"}`;

const tagLabel = (count: number): string => `${count} ${count === 1 ? "tag" : "tags"}`;

const errorMessage = (cause: unknown, fallback: string): string =>
  cause instanceof Error && cause.message ? cause.message : fallback;

export const TagManagerSection = ({
  pins,
  onRenameTag,
  onDeleteTag,
  onSelectTag,
}: TagManagerSectionProps) => {
  const baseId = useId();
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<SortMode>("most");
  const [showAll, setShowAll] = useState(false);
  const [editingTag, setEditingTag] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");
  const [deletingTag, setDeletingTag] = useState<string | null>(null);
  const [busyTag, setBusyTag] = useState<string | null>(null);
  const [status, setStatus] = useState<{ tone: "ok" | "error"; message: string } | null>(null);

  const allTags = useMemo(() => tagCounts(pins), [pins]);
  const existingTags = useMemo(
    () => new Set(allTags.map((tag) => tag.label.toLowerCase())),
    [allTags],
  );

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const list = needle
      ? allTags.filter((tag) => tag.label.toLowerCase().includes(needle))
      : allTags;
    const sorted = [...list];
    if (sort === "most") {
      sorted.sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
    } else if (sort === "least") {
      sorted.sort((a, b) => a.count - b.count || a.label.localeCompare(b.label));
    } else if (sort === "az") {
      sorted.sort((a, b) => a.label.localeCompare(b.label));
    } else {
      sorted.sort((a, b) => b.label.localeCompare(a.label));
    }
    return sorted;
  }, [allTags, query, sort]);

  const visible = showAll ? filtered : filtered.slice(0, INITIAL_VISIBLE);

  const cancelEdits = () => {
    setEditingTag(null);
    setEditValue("");
    setDeletingTag(null);
  };

  const startRename = (tag: string) => {
    setDeletingTag(null);
    setEditingTag(tag);
    setEditValue(tag);
    setStatus(null);
  };

  const saveRename = async (event: FormEvent, fromTag: string) => {
    event.preventDefault();
    if (!onRenameTag || busyTag) return;
    const toTag = editValue.trim().replace(/\s+/g, " ");
    if (!toTag) {
      setStatus({ tone: "error", message: "Enter a tag name." });
      return;
    }
    if (toTag.toLowerCase() === fromTag.toLowerCase()) {
      cancelEdits();
      return;
    }

    const merging = existingTags.has(toTag.toLowerCase());
    setBusyTag(fromTag);
    setStatus(null);
    try {
      const count = await onRenameTag(fromTag, toTag);
      cancelEdits();
      setStatus({
        tone: "ok",
        message: merging
          ? `Merged '${fromTag}' into '${toTag}' across ${dropLabel(count)}.`
          : `Renamed '${fromTag}' to '${toTag}' across ${dropLabel(count)}.`,
      });
    } catch (cause) {
      setStatus({ tone: "error", message: errorMessage(cause, "Couldn't rename that tag.") });
    } finally {
      setBusyTag(null);
    }
  };

  const deleteTag = async (tag: string) => {
    if (!onDeleteTag || busyTag) return;
    setBusyTag(tag);
    setStatus(null);
    try {
      const count = await onDeleteTag(tag);
      setDeletingTag(null);
      setStatus({
        tone: "ok",
        message: `Deleted '${tag}' from ${dropLabel(count)}.`,
      });
    } catch (cause) {
      setStatus({ tone: "error", message: errorMessage(cause, "Couldn't delete that tag.") });
    } finally {
      setBusyTag(null);
    }
  };

  const trimmedEdit = editValue.trim().replace(/\s+/g, " ");

  return (
    <div className={styles.root}>
      <div className={styles.toolbar}>
        <div className={styles.controls}>
          <label className="sr-only" htmlFor={`${baseId}-filter`}>
            filter tags
          </label>
          <input
            id={`${baseId}-filter`}
            className={`wall-input ${styles.search}`}
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="filter tags"
            autoComplete="off"
            spellCheck={false}
          />
          <label className="sr-only" htmlFor={`${baseId}-sort`}>
            sort tags
          </label>
          <select
            id={`${baseId}-sort`}
            className={`wall-input ${styles.select}`}
            value={sort}
            onChange={(event) => setSort(event.target.value as SortMode)}
            aria-label="sort tags"
          >
            {(Object.keys(SORT_LABELS) as SortMode[]).map((mode) => (
              <option key={mode} value={mode}>
                {SORT_LABELS[mode]}
              </option>
            ))}
          </select>
        </div>
        <span className={styles.meta}>
          {filtered.length} of {tagLabel(allTags.length)}
        </span>
      </div>

      {status ? (
        <p
          className={`${styles.status} ${status.tone === "error" ? styles.statusError : styles.statusOk}`}
          role={status.tone === "error" ? "alert" : "status"}
          aria-live="polite"
        >
          {status.message}
        </p>
      ) : null}

      {allTags.length === 0 ? (
        <p className={styles.empty}>no tags yet. tag a drop or import bookmarks to start.</p>
      ) : filtered.length === 0 ? (
        <p className={styles.empty}>no tags match &ldquo;{query.trim()}&rdquo;.</p>
      ) : (
        <>
          <ul className={styles.list}>
            {visible.map((tag) => {
              const editing = editingTag === tag.label;
              const deleting = deletingTag === tag.label;
              const busy = busyTag === tag.label;
              const mergeTarget =
                editing &&
                trimmedEdit &&
                trimmedEdit.toLowerCase() !== tag.label.toLowerCase() &&
                existingTags.has(trimmedEdit.toLowerCase())
                  ? trimmedEdit
                  : null;

              return (
                <li key={tag.label} className={styles.row}>
                  {editing ? (
                    <form
                      className={styles.renameForm}
                      onSubmit={(event) => void saveRename(event, tag.label)}
                    >
                      <div className={styles.renameMain}>
                        <input
                          className={`wall-input ${styles.renameInput}`}
                          value={editValue}
                          onChange={(event) => setEditValue(event.target.value)}
                          aria-label={`new name for ${tag.label}`}
                          autoComplete="off"
                          spellCheck={false}
                          autoFocus
                          disabled={busy}
                        />
                        <span
                          className={`${styles.mergeHint} ${mergeTarget ? styles.mergeWarn : ""}`}
                        >
                          {mergeTarget
                            ? `will merge into existing tag '${mergeTarget}'`
                            : `renaming '${tag.label}'`}
                        </span>
                      </div>
                      <div className={styles.rowActions}>
                        <button
                          type="submit"
                          className={`wall-button ${styles.smallButton}`}
                          disabled={busy || !trimmedEdit}
                        >
                          {busy ? "saving…" : mergeTarget ? "merge" : "save"}
                        </button>
                        <button
                          type="button"
                          className={`wall-button wall-button--quiet ${styles.smallButton}`}
                          onClick={cancelEdits}
                          disabled={busy}
                        >
                          cancel
                        </button>
                      </div>
                    </form>
                  ) : deleting ? (
                    <div className={styles.confirmRow}>
                      <span className={styles.confirmText}>
                        Delete &apos;{tag.label}&apos; from {dropLabel(tag.count)}?
                      </span>
                      <div className={styles.rowActions}>
                        <button
                          type="button"
                          className={`wall-button wall-button--danger ${styles.smallButton}`}
                          onClick={() => void deleteTag(tag.label)}
                          disabled={busy}
                        >
                          {busy ? "deleting…" : "delete tag"}
                        </button>
                        <button
                          type="button"
                          className={`wall-button wall-button--quiet ${styles.smallButton}`}
                          onClick={() => setDeletingTag(null)}
                          disabled={busy}
                        >
                          cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className={styles.tagCell}>
                        {onSelectTag ? (
                          <button
                            type="button"
                            className="wall-tag"
                            onClick={() => onSelectTag(tag.label)}
                            title={`Show drops tagged #${tag.label}`}
                          >
                            <span className="wall-tag__hash" aria-hidden="true">
                              #
                            </span>
                            <span className="wall-tag__label">{tag.label}</span>
                          </button>
                        ) : (
                          <span className="wall-tag">
                            <span className="wall-tag__hash" aria-hidden="true">
                              #
                            </span>
                            <span className="wall-tag__label">{tag.label}</span>
                          </span>
                        )}
                        <span className={styles.count}>{dropLabel(tag.count)}</span>
                      </div>
                      {onRenameTag || onDeleteTag ? (
                        <div className={styles.rowActions}>
                          {onRenameTag ? (
                            <button
                              type="button"
                              className={styles.actionButton}
                              onClick={() => startRename(tag.label)}
                            >
                              rename / merge
                            </button>
                          ) : null}
                          {onDeleteTag ? (
                            <button
                              type="button"
                              className={`${styles.actionButton} ${styles.actionDanger}`}
                              onClick={() => {
                                setEditingTag(null);
                                setEditValue("");
                                setDeletingTag(tag.label);
                                setStatus(null);
                              }}
                            >
                              delete
                            </button>
                          ) : null}
                        </div>
                      ) : null}
                    </>
                  )}
                </li>
              );
            })}
          </ul>
          {!showAll && filtered.length > INITIAL_VISIBLE ? (
            <button
              type="button"
              className={`wall-button wall-button--quiet ${styles.showAll}`}
              onClick={() => setShowAll(true)}
            >
              show all {filtered.length} tags
            </button>
          ) : null}
        </>
      )}
    </div>
  );
};
