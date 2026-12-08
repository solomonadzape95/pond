"use client";

import { useAppName } from "@/lib/client/app-name";
import { BrandMark } from "./brand-mark";

type Props = {
  compact?: boolean;
};

export const Wordmark = ({ compact = false }: Props) => {
  const name = useAppName();

  return (
    <span className={`wordmark ${compact ? "wordmark--compact" : ""}`}>
      <BrandMark size={compact ? 16 : 19} />
      <span className="wordmark-name">{name}</span>
    </span>
  );
};
