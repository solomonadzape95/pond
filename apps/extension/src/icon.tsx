import type { ReactNode } from "react";

export type IconName =
  | "drop"
  | "check"
  | "settings"
  | "close"
  | "search"
  | "link"
  | "lock"
  | "sync"
  | "trash"
  | "external"
  | "undo"
  | "edit"
  | "chevron";

type Props = {
  name: IconName;
  size?: number;
  /** `hover` nudges on hover; `once` draws the check mark on mount. */
  play?: "hover" | "once";
  spin?: boolean;
  className?: string;
};

const PATHS: Record<IconName, ReactNode> = {
  drop: (
    <>
      <path d="M12 3.2c3.1 3.6 5.3 6.3 5.3 9.3a5.3 5.3 0 0 1-10.6 0c0-3 2.2-5.7 5.3-9.3Z" />
      <path d="M9.4 13.5a2.7 2.7 0 0 0 2.6 2.5" />
    </>
  ),
  check: <path pathLength={1} d="M5 12.5 9.3 16.8 19 6.8" />,
  settings: (
    <>
      <path d="M4 7h6M14 7h6" />
      <circle cx="12" cy="7" r="2" />
      <path d="M4 12h10M18 12h2" />
      <circle cx="16" cy="12" r="2" />
      <path d="M4 17h3M11 17h9" />
      <circle cx="9" cy="17" r="2" />
    </>
  ),
  close: <path d="M6 6l12 12M18 6 6 18" />,
  search: (
    <>
      <circle cx="11" cy="11" r="6.5" />
      <path d="m16 16 4.5 4.5" />
    </>
  ),
  link: (
    <>
      <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1.2 1.2" />
      <path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1.2-1.2" />
    </>
  ),
  lock: (
    <>
      <rect x="5" y="11" width="14" height="9" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3M12 15v2" />
    </>
  ),
  sync: (
    <>
      <path d="M20 11a8 8 0 0 0-14.2-4.6L4 8" />
      <path d="M4 4v4h4" />
      <path d="M4 13a8 8 0 0 0 14.2 4.6L20 16" />
      <path d="M20 20v-4h-4" />
    </>
  ),
  trash: (
    <>
      <path d="M4 7h16M9 7V4h6v3" />
      <path d="m6 7 1 12.5h10L18 7" />
      <path d="M10 11v5M14 11v5" />
    </>
  ),
  external: (
    <>
      <path d="M13 5h6v6M19 5l-8 8" />
      <path d="M11 5H5v14h14v-6" />
    </>
  ),
  undo: (
    <>
      <path d="M9 14 4 9l5-5" />
      <path d="M4 9h10a6 6 0 0 1 6 6v2" />
    </>
  ),
  edit: (
    <>
      <path d="M4 20h4L18.3 9.7a2 2 0 0 0-2.8-2.8L5.2 17.2 4 20Z" />
      <path d="m13.8 8.6 2.8 2.8" />
    </>
  ),
  chevron: <path d="m6 9 6 6 6-6" />,
};

/** Decorative inline SVG icon: the surrounding control carries the label. */
export const Icon = ({ name, size = 18, play = "hover", spin = false, className }: Props) => {
  const classes = [
    "icon",
    `icon--${name}`,
    play === "once" ? "icon--play-once" : "icon--play-hover",
    spin ? "icon--spin" : "",
    className ?? "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <svg
      className={classes}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {PATHS[name]}
    </svg>
  );
};
