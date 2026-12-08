"use client";

import type { CSSProperties, KeyboardEvent } from "react";
import { useId, useState } from "react";
import { APP_NAME_MAX_LENGTH, sanitizeAppName } from "@/lib/app-name";
import { setAppName, useAppName } from "@/lib/client/app-name";

type Props = {
  variant?: "hero" | "inline";
  onEditingChange?: (editing: boolean) => void;
  className?: string;
  readOnly?: boolean;
};

export const AppNameField = ({
  variant = "hero",
  onEditingChange,
  className = "",
  readOnly = false,
}: Props) => {
  const name = useAppName();
  const [draft, setDraft] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const hintId = useId();
  const isHero = variant === "hero";
  const value = draft ?? name;
  const sizingCount = Math.max(1, value.length || name.length);
  // Match the DECODE wordmark scale, then cap the font size so the longest
  // name (10 glyphs at 0.6em, tightened by -0.035em tracking) still fits.
  const heroSize = `min(clamp(84px, 17vw, 280px), ${(90 / (sizingCount * 0.565)).toFixed(3)}vw)`;
  // Keep the field width stable while the name is temporarily empty.
  const ghost = value || " ".repeat(sizingCount);

  const begin = () => {
    if (editing) return;
    setDraft(name);
    setEditing(true);
    onEditingChange?.(true);
  };

  const end = () => {
    setEditing(false);
    onEditingChange?.(false);
  };

  const commit = (nextValue: string) => {
    setAppName(nextValue);
    setDraft(null);
    end();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      commit(event.currentTarget.value);
      event.currentTarget.blur();
    }

    if (event.key === "Escape") {
      event.preventDefault();
      event.currentTarget.value = name;
      setDraft(null);
      end();
      event.currentTarget.blur();
    }
  };

  return (
    <span
      className={`app-name-field ${isHero ? "app-name-field--hero" : "app-name-field--inline"} ${
        readOnly ? "app-name-field--readonly" : ""
      } ${className}`}
      style={
        isHero
          ? ({ "--app-name-size": heroSize } as CSSProperties & Record<"--app-name-size", string>)
          : undefined
      }
    >
      {readOnly ? (
        <span className="app-name-field__text">{name}</span>
      ) : (
        <>
          <span className="app-name-field__ghost" aria-hidden="true">
            {ghost}
          </span>
          <input
            className="app-name-field__input"
            value={value}
            onChange={(event) => setDraft(sanitizeAppName(event.target.value))}
            onFocus={begin}
            onBlur={(event) => commit(event.currentTarget.value)}
            onKeyDown={onKeyDown}
            aria-label="App name"
            aria-describedby={hintId}
            size={1}
            maxLength={APP_NAME_MAX_LENGTH}
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            inputMode="text"
          />
          <span id={hintId} className="sr-only">
            Use only the letters o, p, e, n, c, and d. Press enter to keep the name or escape to cancel.
          </span>
        </>
      )}
    </span>
  );
};
