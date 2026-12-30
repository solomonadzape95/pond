"use client";

import { useState } from "react";
import type { Pin } from "@pinboard/core";
import { SiteFavicon } from "./site-favicon";
import styles from "./drop-card.module.css";

type DropCardProps = {
  pin: Pin;
  onOpen: (pin: Pin) => void;
  variant?: "marquee" | "grid" | "mini";
  duplicate?: boolean;
};

/** Shared accent ramp, kept for existing consumers such as the drop sheet. */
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

const domainFromUrl = (url: string): string => {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
};

export const DropCard = ({ pin, onOpen, variant = "grid", duplicate = false }: DropCardProps) => {
  const [brokenImage, setBrokenImage] = useState<string | null>(null);
  const [loadedImage, setLoadedImage] = useState<string | null>(null);

  const isMini = variant === "mini";
  const image = pin.image?.trim() ?? "";
  const showImage = !isMini && Boolean(image) && brokenImage !== image;
  const domain = pin.domain?.trim() || domainFromUrl(pin.url);
  const title = dropName(pin);

  const className = [styles.card, styles[variant], duplicate ? styles.duplicate : ""]
    .filter(Boolean)
    .join(" ");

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
        <span className={styles.primary}>
          <SiteFavicon
            className={styles.favicon}
            domain={domain}
            favicon={pin.favicon}
            size={isMini ? 16 : 20}
          />
          <span className={styles.title}>{title}</span>
        </span>
        {isMini ? (
          domain ? <span className={styles.miniDomain}>{domain}</span> : null
        ) : (
          <span className={styles.footer}>
            <span className={styles.footerLeft}>
              {domain ? <span className={styles.domain}>{domain}</span> : null}
              {pin.unread ? <span className={styles.flag}>· unread</span> : null}
              {pin.archived ? <span className={styles.flag}>· archived</span> : null}
            </span>
            <span className={styles.arrow} aria-hidden="true">
              ↗
            </span>
          </span>
        )}
      </span>
    </>
  );

  if (duplicate) {
    return (
      <div
        className={className}
        aria-hidden="true"
        tabIndex={-1}
        onClick={() => onOpen(pin)}
      >
        {body}
      </div>
    );
  }

  return (
    <button type="button" className={className} onClick={() => onOpen(pin)}>
      {body}
    </button>
  );
};
