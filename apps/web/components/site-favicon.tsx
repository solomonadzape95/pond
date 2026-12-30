"use client";

import { useMemo, useState, type CSSProperties } from "react";

type SiteFaviconProps = {
  domain?: string;
  favicon?: string;
  size?: number;
  className?: string;
};

const isHttpUrl = (value: string): boolean => {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
};

const initialFor = (domain: string): string => {
  const cleaned = domain.trim().replace(/^www\./i, "");
  return cleaned.charAt(0).toUpperCase() || "·";
};

export const SiteFavicon = ({
  domain,
  favicon,
  size = 20,
  className,
}: SiteFaviconProps) => {
  const normalizedDomain = domain?.trim().toLowerCase() ?? "";

  const sources = useMemo(() => {
    const list: string[] = [];
    const explicit = favicon?.trim();
    if (explicit && isHttpUrl(explicit)) list.push(explicit);
    if (normalizedDomain.includes(".") && !/[\s/?#@]/.test(normalizedDomain)) {
      const proxied = `/api/favicon?domain=${encodeURIComponent(normalizedDomain)}`;
      if (!list.includes(proxied)) list.push(proxied);
    }
    return list;
  }, [favicon, normalizedDomain]);

  const [failedSources, setFailedSources] = useState<string[]>([]);
  const source = sources.find((candidate) => !failedSources.includes(candidate));

  const box: CSSProperties = {
    width: size,
    height: size,
    flex: "none",
    borderRadius: 4,
    boxSizing: "border-box",
  };

  if (source) {
    return (
      <img
        className={className}
        src={source}
        alt=""
        aria-hidden="true"
        width={size}
        height={size}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        draggable={false}
        style={{ ...box, display: "block", objectFit: "contain" }}
        onError={() =>
          setFailedSources((previous) =>
            previous.includes(source) ? previous : [...previous, source],
          )
        }
      />
    );
  }

  return (
    <span
      className={className}
      aria-hidden="true"
      style={{
        ...box,
        display: "grid",
        placeItems: "center",
        overflow: "hidden",
        border: "1px solid var(--wall-line-strong, #4d4d4d)",
        background: "var(--wall-raised, #1b1b1b)",
        color: "var(--wall-muted, #8f8f8f)",
        fontFamily: "var(--wall-sans, system-ui, -apple-system, sans-serif)",
        fontSize: Math.max(9, Math.round(size * 0.5)),
        fontWeight: 700,
        lineHeight: 1,
        userSelect: "none",
      }}
    >
      {initialFor(normalizedDomain)}
    </span>
  );
};
