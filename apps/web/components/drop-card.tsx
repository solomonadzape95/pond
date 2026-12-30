"use client";

import { useState, type CSSProperties } from "react";
import type { Pin } from "@pinboard/core";
import styles from "./drop-card.module.css";

type DropCardProps = {
  pin: Pin;
  onOpen: (pin: Pin) => void;
  variant?: "marquee" | "grid" | "mini";
  duplicate?: boolean;
};

/** Shared accent ramp, reused by the sheet so cards and chips agree. */
export const DROP_ACCENTS = [
  "var(--wall-signal, #6f8cff)",
  "var(--wall-mint, #7bd8b0)",
  "var(--wall-rose, #df8a9b)",
  "var(--wall-amber, #e0a33e)",
] as const;

const hashString = (value: string): number => {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
};

/** Deterministic seed from the site, so a domain keeps the same colour. */
export const dropSeed = (pin: Pick<Pin, "id" | "domain">): number =>
  hashString(pin.domain?.trim() || pin.id);

export const dropHue = (pin: Pick<Pin, "id" | "domain">): number => dropSeed(pin) % 360;

export const dropAccent = (pin: Pick<Pin, "id" | "domain">): string =>
  DROP_ACCENTS[dropSeed(pin) % DROP_ACCENTS.length];

export const dropName = (pin: Pick<Pin, "title" | "domain">): string =>
  pin.title?.trim() || pin.domain;

export const dropInitial = (pin: Pick<Pin, "domain" | "url" | "title">): string => {
  const source = pin.domain || pin.url || pin.title || "";
  const cleaned = source.replace(/^https?:\/\//i, "").replace(/^www\./i, "").trim();
  return cleaned.charAt(0).toUpperCase() || "·";
};

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

const formatDropDate = (timestamp: number): string => {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return "";
  const date = new Date(timestamp);
  const year = date.getFullYear();
  const label = `${MONTHS[date.getMonth()]} ${date.getDate()}`;
  return year === new Date().getFullYear() ? label : `${label}, ${year}`;
};

export const DropCard = ({ pin, onOpen, variant = "grid", duplicate = false }: DropCardProps) => {
  const [brokenImage, setBrokenImage] = useState<string | null>(null);
  const [loadedImage, setLoadedImage] = useState<string | null>(null);

  const isMini = variant === "mini";
  const image = pin.image?.trim() ?? "";
  const showImage = !isMini && Boolean(image) && brokenImage !== image;
  const domain = pin.domain?.trim() || pin.url || "";
  const date = formatDropDate(pin.createdAt);
  const selection = pin.selection?.trim() ?? "";
  const note = pin.note?.trim() ?? "";
  const description = pin.description?.trim() ?? "";
  const snippet = selection || note || description;
  const highlighted = Boolean(selection);
  const tags = (pin.tags ?? []).map((tag) => tag.trim()).filter(Boolean);
  const visibleTags = tags.slice(0, 3);
  const extraTags = tags.length - visibleTags.length;

  const className = [styles.card, styles[variant], duplicate ? styles.duplicate : ""]
    .filter(Boolean)
    .join(" ");

  const style = {
    "--drop-hue": String(dropHue(pin)),
    "--drop-accent": dropAccent(pin),
  } as CSSProperties;

  const body = (
    <>
      {showImage ? (
        <span className={styles.thumb}>
          <img
            className={styles.image}
            data-loaded={loadedImage === image ? "true" : undefined}
            src={image}
            alt=""
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            onLoad={() => setLoadedImage(image)}
            onError={() => setBrokenImage(image)}
          />
        </span>
      ) : null}
      <span className={styles.body}>
        <span className={styles.meta}>
          <span className={styles.metaSource}>
            <span className={styles.dot} aria-hidden="true" />
            <span className={styles.domain}>{domain}</span>
          </span>
          {isMini ? null : (
            <span className={styles.metaRight}>
              {date ? <span className={styles.date}>{date}</span> : null}
              {pin.unread ? (
                <span className={`${styles.pill} ${styles.pillUnread}`}>unread</span>
              ) : null}
              {pin.archived ? (
                <span className={`${styles.pill} ${styles.pillArchived}`}>archived</span>
              ) : null}
              {highlighted ? (
                <span className={`${styles.pill} ${styles.pillHighlight}`}>highlight</span>
              ) : null}
            </span>
          )}
        </span>
        <span className={styles.title}>{dropName(pin)}</span>
        {!isMini && snippet ? (
          <span
            className={`${styles.snippet} ${highlighted ? styles.snippetHighlight : ""}`}
          >
            {snippet}
          </span>
        ) : null}
        {!isMini && visibleTags.length ? (
          <span className={styles.tags}>
            {visibleTags.map((tag) => (
              <span key={tag} className={styles.tag}>
                #{tag}
              </span>
            ))}
            {extraTags > 0 ? <span className={styles.tagMore}>+{extraTags}</span> : null}
          </span>
        ) : null}
      </span>
    </>
  );

  if (duplicate) {
    return (
      <div
        className={className}
        style={style}
        aria-hidden="true"
        tabIndex={-1}
        onClick={() => onOpen(pin)}
      >
        {body}
      </div>
    );
  }

  return (
    <button type="button" className={className} style={style} onClick={() => onOpen(pin)}>
      {body}
    </button>
  );
};
