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

export const DropCard = ({ pin, onOpen, variant = "grid", duplicate = false }: DropCardProps) => {
  const [brokenImage, setBrokenImage] = useState<string | null>(null);
  const [brokenIcon, setBrokenIcon] = useState<string | null>(null);

  const image = pin.image?.trim() ?? "";
  const icon = pin.favicon?.trim() ?? "";
  const showImage = Boolean(image) && brokenImage !== image;
  const showIcon = Boolean(icon) && brokenIcon !== icon;
  const className = [styles.card, styles[variant]].filter(Boolean).join(" ");

  const style = {
    "--drop-hue": String(dropHue(pin)),
    "--drop-accent": dropAccent(pin),
  } as CSSProperties;

  const body = (
    <>
      <div className={styles.media} aria-hidden="true">
        {showImage ? (
          <img
            className={styles.image}
            src={image}
            alt=""
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => setBrokenImage(image)}
          />
        ) : (
          <div className={styles.fallback}>
            {showIcon ? (
              <img
                className={styles.fallbackIcon}
                src={icon}
                alt=""
                loading="lazy"
                referrerPolicy="no-referrer"
                onError={() => setBrokenIcon(icon)}
              />
            ) : (
              <span className={styles.fallbackInitial}>{dropInitial(pin)}</span>
            )}
          </div>
        )}
      </div>

      <span className={styles.scrim} aria-hidden="true" />
      <span className={styles.accent} aria-hidden="true" />
      <span className={styles.name}>{dropName(pin)}</span>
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
