import type { CSSProperties } from "react";

export type ClickonName =
  | "wall"
  | "pin"
  | "settings"
  | "trash"
  | "link"
  | "search-file"
  | "copy"
  | "add"
  | "add-file"
  | "cancel"
  | "download"
  | "folder"
  | "maximize";

type Props = {
  name: ClickonName;
  size?: number;
  className?: string;
};

export const Clickon = ({ name, size = 16, className = "" }: Props) => (
  <span
    className={`clickon ${className}`}
    style={
      {
        width: size,
        height: size,
        "--clickon": `url(/icons/clickons/${name}.svg)`,
      } as CSSProperties & Record<"--clickon", string>
    }
    aria-hidden="true"
  />
);
