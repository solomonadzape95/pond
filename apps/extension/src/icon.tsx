import { LordIcon, type LordIconElement } from "@lordicon/react";
import { useEffect, useRef } from "react";

/** Lordicon System / Outline icons bundled with the extension (hover-pinch). */
const ICONS = {
  check: "/icons/lordicon/system-outline-37-check-hover-pinch.json",
  settings: "/icons/lordicon/system-outline-475-lifebuoy-hover-pinch.json",
  link: "/icons/lordicon/system-outline-11-link-hover-pinch.json",
  drop: "/icons/lordicon/system-outline-362-article-hover-pinch.json",
  lock: "/icons/lordicon/system-outline-94-lock-hover-pinch.json",
} as const;

type Props = {
  name: keyof typeof ICONS;
  size?: number;
  /** `hover` plays when the enclosing button is hovered or focused; `once` on mount. */
  play?: "hover" | "once";
  className?: string;
};

/** Decorative: the surrounding control carries the label. */
export const Icon = ({ name, size = 18, play = "hover", className }: Props) => {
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
      target={play === "hover" ? "button" : undefined}
      currentColor
      aria-hidden="true"
      className={className ? `icon-lord ${className}` : "icon-lord"}
      style={{ width: size, height: size }}
    />
  );
};
