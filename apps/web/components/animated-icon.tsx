"use client";

import { LordIcon, type LordIconElement } from "@lordicon/react";
import { useEffect, useRef } from "react";

/**
 * Lordicon System / Outline icons, Lottie JSON in public/icons. Every file
 * has one state, `hover-pinch`.
 */
const ICONS = {
  check: "/icons/system-outline-37-check-hover-pinch.json",
  sync: "/icons/system-outline-368-anchor-hover-pinch.json",
  search: "/icons/system-outline-19-magnifier-hover-pinch.json",
  copy: "/icons/system-outline-751-arrow-out-square-hover-pinch.json",
  link: "/icons/system-outline-11-link-hover-pinch.json",
  profile: "/icons/system-outline-21-avatar-hover-pinch.json",
  settings: "/icons/system-outline-475-lifebuoy-hover-pinch.json",
  lock: "/icons/system-outline-94-lock-hover-pinch.json",
  drop: "/icons/system-outline-362-article-hover-pinch.json",
} as const;

export type AnimatedIconName = keyof typeof ICONS;

type Props = {
  name: AnimatedIconName;
  /** Pixel size; also set in CSS so nothing shifts before the player loads. */
  size?: number;
  /**
   * `hover` (default) plays when the pointer or focus enters the closest
   * `target` ancestor. `once` plays a single time when the icon appears, for a
   * confirmation such as "saved".
   */
  play?: "hover" | "once";
  target?: string;
  className?: string;
};

/** Decorative: the surrounding button or text always carries the meaning. */
export const AnimatedIcon = ({ name, size = 18, play = "hover", target = "button, a", className }: Props) => {
  const ref = useRef<LordIconElement>(null);

  useEffect(() => {
    if (play === "once") void ref.current?.play({ state: "hover-pinch" });
  }, [play]);

  return (
    <LordIcon
      ref={ref}
      src={ICONS[name]}
      state="hover-pinch"
      trigger={play === "hover" ? "hover" : undefined}
      target={play === "hover" ? target : undefined}
      currentColor
      aria-hidden="true"
      className={className ? `pond-icon ${className}` : "pond-icon"}
      style={{ width: size, height: size }}
    />
  );
};
