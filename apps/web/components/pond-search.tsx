"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useAppName } from "@/lib/client/app-name";
import { BrandMark } from "./brand-mark";
import { HeroField } from "./hero-field";
import { Clickon } from "./icon";

type Props = {
  query: string;
  searching: boolean;
  onQueryChange: (value: string) => void;
};

const PHRASES = [
  "search for a drop",
  "what do you want?",
  "find by meaning",
  "untangle a thought",
  "what did you keep?",
  "search by feeling",
];

const TYPE_MS = 35;
const HOLD_MS = 5000;
const DELETE_MS = 18;
const GAP_MS = 420;

type Typing = {
  phrase: number;
  length: number;
  deleting: boolean;
};

const scrollBehavior = (): ScrollBehavior =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";

export const PondSearch = ({ query, searching, onQueryChange }: Props) => {
  const name = useAppName();
  const inputRef = useRef<HTMLInputElement>(null);
  const wasSearching = useRef(false);
  const [focused, setFocused] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [typing, setTyping] = useState<Typing>({ phrase: 0, length: 0, deleting: false });

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReducedMotion(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    if (searching === wasSearching.current) return;
    wasSearching.current = searching;
    window.scrollTo({ top: 0, behavior: scrollBehavior() });
  }, [searching]);

  // Typing anywhere on the page goes into the search field. Focusing during
  // keydown lets the browser deliver this keystroke to the input.
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key.length !== 1 || event.key === " ") return;
      const input = inputRef.current;
      if (!input || document.activeElement === input) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable='true'], [role='dialog']")) return;
      if (document.querySelector("[role='dialog'][aria-modal='true']")) return;
      input.focus({ preventScroll: true });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const typingActive = !focused && !query.trim() && !searching && !reducedMotion;

  useEffect(() => {
    if (!typingActive) return;

    const phrase = PHRASES[typing.phrase];

    if (!typing.deleting && typing.length === phrase.length) {
      const timer = window.setTimeout(() => {
        setTyping((current) => ({ ...current, deleting: true }));
      }, HOLD_MS);
      return () => window.clearTimeout(timer);
    }

    if (typing.deleting && typing.length === 0) {
      const timer = window.setTimeout(() => {
        setTyping((current) => ({
          phrase: (current.phrase + 1) % PHRASES.length,
          length: 0,
          deleting: false,
        }));
      }, GAP_MS);
      return () => window.clearTimeout(timer);
    }

    const timer = window.setTimeout(
      () => {
        setTyping((current) => ({
          ...current,
          length: current.length + (current.deleting ? -1 : 1),
        }));
      },
      typing.deleting ? DELETE_MS : TYPE_MS,
    );

    return () => window.clearTimeout(timer);
  }, [typingActive, typing]);

  const showPhrase = !focused && !query.trim() && !searching;
  const phrase = reducedMotion
    ? PHRASES[0]
    : PHRASES[typing.phrase].slice(0, typing.length);

  const clear = () => {
    onQueryChange("");
    inputRef.current?.focus();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Escape" || !query) return;
    event.preventDefault();
    clear();
  };

  return (
    <section
      className="pond-hero"
      data-searching={searching ? "true" : "false"}
      aria-label="Search your pond"
    >
      <HeroField />

      <div className="pond-hero__inner">
        <h1 className="pond-wordmark">
          <BrandMark size={48} className="pond-wordmark__mark" />
          <span className="pond-wordmark__name">{name}</span>
        </h1>

        <div className="pond-search">
          <div className="pond-search__field">
            <input
              ref={inputRef}
              id="pond-search-input"
              className="pond-search__input"
              type="text"
              value={query}
              onChange={(event) => onQueryChange(event.target.value)}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              onKeyDown={onKeyDown}
              placeholder={showPhrase ? "" : "search your pond"}
              aria-label="Search your pond"
              aria-controls={searching ? "pond-results" : undefined}
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              inputMode="search"
              enterKeyHint="search"
            />

            {showPhrase ? (
              <span className="pond-search__phrase" aria-hidden="true">
                <span>{phrase}</span>
                <span className="pond-search__phrase-caret" />
              </span>
            ) : null}

            {query ? (
              <button type="button" className="pond-search__clear" onClick={clear} aria-label="Clear search">
                <Clickon name="cancel" size={16} />
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </section>
  );
};
