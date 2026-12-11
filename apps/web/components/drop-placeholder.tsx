"use client";

import { memo } from "react";
import { useTheme } from "@/lib/client/theme";

/**
 * Preview for a drop without an image: the landing's square field on black.
 * A ragged cluster grows from one corner, seeded by the site, so the same
 * site always gets the same pattern. Pure SVG, no canvas or animation.
 */
const COLUMNS = 16;
const ROWS = 12;
const CELL = 10;

const hash = (x: number, y: number, seed: number): number => {
  let value = Math.imul(x + 1, 374761393) + Math.imul(y + 1, 668265263) + Math.imul(seed + 1, 1442695041);
  value = Math.imul(value ^ (value >>> 13), 1274126177);
  return ((value ^ (value >>> 16)) >>> 0) / 4294967295;
};

const smoothstep = (edge0: number, edge1: number, value: number): number => {
  const t = Math.max(0, Math.min(1, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
};

type Square = { x: number; y: number; alpha: number; accent: boolean };

const buildSquares = (seed: number): Square[] => {
  // Pick a corner per site: 0 top-left, 1 top-right, 2 bottom-right, 3 bottom-left.
  const corner = seed % 4;
  const flipX = corner === 1 || corner === 2;
  const flipY = corner === 2 || corner === 3;
  const reach = 0.62 + hash(1, 2, seed) * 0.22;
  const squares: Square[] = [];
  let accentPlaced = false;

  for (let row = 0; row < ROWS; row += 1) {
    for (let column = 0; column < COLUMNS; column += 1) {
      const nx = (column + 0.5) / COLUMNS;
      const ny = (row + 0.5) / ROWS;
      const dx = flipX ? 1 - nx : nx;
      const dy = flipY ? 1 - ny : ny;
      const noise = (hash(column >> 1, row >> 1, seed + 7) - 0.5) * 0.14;
      const distance = Math.sqrt(dx * dx * 0.55 + dy * dy) / reach + noise;
      const density = 1 - smoothstep(0.02, 0.95, distance);
      if (hash(column, row, seed) > density * 0.95 + 0.02) continue;

      const bright = hash(column, row, seed + 11) > 0.93;
      const alpha = bright ? 0.55 : 0.12 + hash(column, row, seed + 5) * 0.24;
      const accent = !accentPlaced && distance > 0.25 && distance < 0.55 && hash(column, row, seed + 3) > 0.82;
      if (accent) accentPlaced = true;
      squares.push({ x: column * CELL, y: row * CELL, alpha, accent });
    }
  }
  return squares;
};

// Patterns are drawn once per site as a tiny SVG image and cached, so each
// card is one element instead of dozens of <rect>s. The page's ink colour
// is read once; the accent comes from the site's colour.
const ACCENTS = ["#6f8cff", "#7bd8b0", "#df8a9b", "#e0a33e"];
const cache = new Map<string, string>();

const inkColour = (): string => {
  if (typeof window === "undefined") return "#e8eaeb";
  return getComputedStyle(document.documentElement).getPropertyValue("--wall-ink").trim() || "#e8eaeb";
};

const placeholderUrl = (seed: number, ink: string): string => {
  const key = `${seed}:${ink}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const accent = ACCENTS[seed % ACCENTS.length];
  const rects = buildSquares(seed)
    .map((sq) =>
      sq.accent
        ? `<rect x="${sq.x + 0.5}" y="${sq.y + 0.5}" width="${CELL - 1}" height="${CELL - 1}" fill="${accent}" fill-opacity=".85"/>`
        : `<rect x="${sq.x + 0.5}" y="${sq.y + 0.5}" width="${CELL - 1}" height="${CELL - 1}" fill="none" stroke="${ink}" stroke-width=".6" stroke-opacity="${sq.alpha.toFixed(2)}"/>`,
    )
    .join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${COLUMNS * CELL} ${ROWS * CELL}" preserveAspectRatio="xMidYMid slice" shape-rendering="crispEdges">${rects}</svg>`;
  const url = `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
  cache.set(key, url);
  return url;
};

type Props = { seed: number };

export const DropPlaceholder = memo(function DropPlaceholder({ seed }: Props) {
  // Re-render on theme change so the squares take the new ink colour.
  useTheme();
  const ink = inkColour();
  return (
    <span
      aria-hidden="true"
      style={{
        position: "absolute",
        inset: 0,
        background: `var(--wall-bg, #08090a) ${placeholderUrl(seed, ink)} center / cover no-repeat`,
      }}
    />
  );
});
