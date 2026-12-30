"use client";

import {
  createElement,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent,
} from "react";
import styles from "./tag-input.module.css";

export const normalizeTagToken = (raw: string): string =>
  raw
    .trim()
    .toLowerCase()
    .replace(/^#+/, "")
    .replace(/\s+/g, " ")
    .trim();

export const splitTagTokens = (raw: string): string[] => {
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const part of raw.split(",")) {
    const tag = normalizeTagToken(part);
    if (!tag || seen.has(tag)) continue;
    seen.add(tag);
    tags.push(tag);
  }
  return tags;
};

export const mergeTagTokens = (
  existing: readonly string[],
  incoming: readonly string[],
  maxTags?: number,
): string[] => {
  const cap = maxTags ?? Number.POSITIVE_INFINITY;
  const seen = new Set<string>();
  const tags: string[] = [];

  for (const candidate of [...existing, ...incoming]) {
    if (tags.length >= cap) break;
    const tag = normalizeTagToken(candidate);
    if (!tag || seen.has(tag)) continue;
    seen.add(tag);
    tags.push(tag);
  }

  return tags;
};

export const consumeCommaDraft = (
  existing: readonly string[],
  nextRaw: string,
  maxTags?: number,
): { tags: string[]; draft: string } => {
  const commaIndex = nextRaw.lastIndexOf(",");
  if (commaIndex === -1) {
    return { tags: [...existing], draft: nextRaw };
  }

  const head = nextRaw.slice(0, commaIndex);
  const tail = nextRaw.slice(commaIndex + 1);
  return {
    tags: mergeTagTokens(existing, splitTagTokens(head), maxTags),
    draft: tail.trim() ? tail : "",
  };
};

export type TagInputProps = {
  id?: string;
  name?: string;
  value: string[];
  onChange: (tags: string[]) => void;
  draft?: string;
  onDraftChange?: (draft: string) => void;
  placeholder?: string;
  disabled?: boolean;
  compact?: boolean;
  ariaLabel?: string;
  className?: string;
  maxTags?: number;
};

export const TagInput = ({
  id,
  name,
  value,
  onChange,
  draft,
  onDraftChange,
  placeholder,
  disabled = false,
  compact = false,
  ariaLabel,
  className,
  maxTags,
}: TagInputProps) => {
  const [internalDraft, setInternalDraft] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const controlled = draft !== undefined;
  const currentDraft = controlled ? draft : internalDraft;

  const setDraft = (next: string) => {
    if (!controlled) setInternalDraft(next);
    onDraftChange?.(next);
  };

  const commitTokens = (raw: string) => {
    const tokens = splitTagTokens(raw);
    if (!tokens.length) return;
    onChange(mergeTagTokens(value, tokens, maxTags));
  };

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    const nextRaw = event.target.value;
    if (!nextRaw.includes(",")) {
      setDraft(nextRaw);
      return;
    }

    const { tags, draft: nextDraft } = consumeCommaDraft(value, nextRaw, maxTags);
    onChange(tags);
    setDraft(nextDraft);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;

    if (event.key === "Enter") {
      if (!currentDraft.trim()) return;
      event.preventDefault();
      commitTokens(currentDraft);
      setDraft("");
      return;
    }

    if (event.key === "Backspace" && currentDraft === "" && value.length > 0) {
      event.preventDefault();
      onChange(value.slice(0, -1));
    }
  };

  const handlePaste = (event: ClipboardEvent<HTMLInputElement>) => {
    const pasted = event.clipboardData.getData("text");
    if (!pasted.includes(",")) return;
    event.preventDefault();
    const tokens = splitTagTokens(`${currentDraft}${pasted}`);
    if (tokens.length) {
      onChange(mergeTagTokens(value, tokens, maxTags));
    }
    setDraft("");
  };

  const handleBlur = (event: FocusEvent<HTMLInputElement>) => {
    const nextFocus = event.relatedTarget;
    if (nextFocus instanceof Node && containerRef.current?.contains(nextFocus)) {
      return;
    }
    if (!currentDraft.trim()) return;
    commitTokens(currentDraft);
    setDraft("");
  };

  const handleBoxClick = (event: MouseEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement | null;
    if (target?.closest("button")) return;
    inputRef.current?.focus();
  };

  const removeTag = (tag: string, index: number) => {
    onChange(value.filter((item, itemIndex) => !(item === tag && itemIndex === index)));
    inputRef.current?.focus();
  };

  const shownPlaceholder =
    value.length === 0 ? (placeholder ?? "add tag, press comma") : "add another…";
  const boxClassName = [styles.box, compact ? styles.compact : "", className ?? ""]
    .filter(Boolean)
    .join(" ");

  // Chips live in one array slot and the input is a separately keyed sibling,
  // so adding tags never shifts the input's position in the children list.
  // createElement is used instead of JSX so vitest can parse this file under
  // the project's `jsx: preserve` setting.
  /* eslint-disable react-hooks/refs -- refs are attached via createElement props */
  const chips = value.map((tag, index) =>
    createElement(
      "span",
      { key: `${tag}-${index}`, className: styles.chip },
      createElement(
        "span",
        { className: styles.hash, "aria-hidden": "true" },
        "#",
      ),
      createElement("span", { className: styles.label }, tag),
      createElement(
        "button",
        {
          type: "button",
          className: styles.remove,
          onClick: (event: MouseEvent<HTMLButtonElement>) => {
            event.stopPropagation();
            removeTag(tag, index);
          },
          disabled,
          "aria-label": `remove tag ${tag}`,
        },
        "×",
      ),
    ),
  );

  return createElement(
    "div",
    {
      ref: containerRef,
      className: boxClassName,
      "data-disabled": disabled ? "true" : undefined,
      onClick: handleBoxClick,
    },
    chips,
    createElement("input", {
      key: "tag-input-field",
      ref: inputRef,
      id,
      name,
      className: styles.input,
      type: "text",
      value: currentDraft,
      onChange: handleChange,
      onKeyDown: handleKeyDown,
      onPaste: handlePaste,
      onBlur: handleBlur,
      placeholder: shownPlaceholder,
      disabled,
      "aria-label": ariaLabel,
      autoComplete: "off",
      autoCapitalize: "off",
      spellCheck: false,
    }),
  );
  /* eslint-enable react-hooks/refs */
};

export default TagInput;
