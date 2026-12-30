"use client";

import { matchAutoTagRules, parseAutoTagRules } from "@pinboard/core";
import { useEffect, useId, useMemo, useState } from "react";
import styles from "./auto-tag-rules-section.module.css";

type AutoTagRulesSectionProps = {
  rules: string;
  onSaveRules?: (next: string) => void;
};

const EXAMPLES = [
  "youtube.com video",
  "reddit.com/r/Music music reddit",
  'awwwards.com "web design" inspiration',
  "# comment",
] as const;

const CHIP_ACCENTS = ["chipSignal", "chipMint", "chipRose"] as const;

export const AutoTagRulesSection = ({ rules, onSaveRules }: AutoTagRulesSectionProps) => {
  const baseId = useId();
  const [draftOverride, setDraftOverride] = useState<string | null>(null);
  const [testUrl, setTestUrl] = useState("");
  const [saved, setSaved] = useState(false);
  const draft = draftOverride ?? rules;

  useEffect(() => {
    if (!saved) return;
    const timer = window.setTimeout(() => setSaved(false), 1800);
    return () => window.clearTimeout(timer);
  }, [saved]);

  const parsedRules = useMemo(() => parseAutoTagRules(draft), [draft]);
  const matchedTags = useMemo(
    () => (testUrl.trim() ? matchAutoTagRules(draft, testUrl.trim()) : []),
    [draft, testUrl],
  );
  const dirty = draft !== rules;

  const saveRules = () => {
    if (!onSaveRules) return;
    onSaveRules(draft);
    setSaved(true);
  };

  return (
    <div className={styles.root}>
      <div className={styles.headerRow}>
        <span className={styles.label}>auto-tag rules</span>
        <span className={styles.count}>
          {parsedRules.length} {parsedRules.length === 1 ? "rule" : "rules"}
        </span>
      </div>
      <p className={styles.hint}>
        One rule per line: a url pattern followed by tags. Quote tags that contain spaces; lines
        starting with # are ignored. New drops pick up matching tags.
      </p>

      <pre className={styles.examples} aria-label="rule syntax examples">
        <code>{EXAMPLES.join("\n")}</code>
      </pre>

      <label className="sr-only" htmlFor={`${baseId}-rules`}>
        auto-tag rules
      </label>
      <textarea
        id={`${baseId}-rules`}
        className={`wall-textarea ${styles.textarea}`}
        value={draft}
        onChange={(event) => {
          setDraftOverride(event.target.value);
          setSaved(false);
        }}
        rows={6}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        placeholder={EXAMPLES.join("\n")}
      />

      <div className={styles.saveRow}>
        <button
          type="button"
          className="wall-button"
          onClick={saveRules}
          disabled={!onSaveRules || !dirty}
        >
          save rules
        </button>
        {saved ? (
          <span
            className={`wall-status wall-status--ok ${styles.savedStatus}`}
            role="status"
            aria-live="polite"
          >
            <span className="wall-status__dot" aria-hidden="true" />
            saved
          </span>
        ) : dirty && onSaveRules ? (
          <span className={styles.unsaved}>unsaved changes</span>
        ) : null}
      </div>

      <div className={styles.tester}>
        <label className={styles.label} htmlFor={`${baseId}-test`}>
          test a url
        </label>
        <input
          id={`${baseId}-test`}
          className={`wall-input ${styles.testInput}`}
          type="url"
          inputMode="url"
          value={testUrl}
          onChange={(event) => setTestUrl(event.target.value)}
          placeholder="https://youtube.com/watch?v=abc"
          autoComplete="off"
          spellCheck={false}
        />
        <div className={styles.matches} role="status" aria-live="polite">
          {testUrl.trim() ? (
            matchedTags.length > 0 ? (
              <ul className={styles.chips}>
                {matchedTags.map((tag, index) => (
                  <li
                    key={tag}
                    className={`${styles.chip} ${
                      styles[CHIP_ACCENTS[index % CHIP_ACCENTS.length]!]
                    }`}
                  >
                    {tag}
                  </li>
                ))}
              </ul>
            ) : (
              <span className={styles.noMatch}>no rules match this url</span>
            )
          ) : (
            <span className={styles.noMatch}>paste a url to preview tags from your draft rules</span>
          )}
        </div>
      </div>
    </div>
  );
};
