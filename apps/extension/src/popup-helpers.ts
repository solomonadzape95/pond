import type { ExtensionStatus, SyncStateSnapshot, XImportResponse } from "./messages";

type ParsedVersion = {
  core: [number, number, number];
  prerelease: string[];
};

const parseVersion = (raw: string): ParsedVersion | null => {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim().replace(/^v/i, "").split("+")[0] ?? "";
  if (!trimmed) return null;
  const dash = trimmed.indexOf("-");
  const coreText = dash >= 0 ? trimmed.slice(0, dash) : trimmed;
  const preText = dash >= 0 ? trimmed.slice(dash + 1) : "";
  const parts = coreText.split(".");
  if (parts.length === 0 || parts.length > 3) return null;
  const numbers: number[] = [];
  for (const part of parts) {
    if (!/^\d+$/.test(part)) return null;
    const value = Number(part);
    if (!Number.isSafeInteger(value)) return null;
    numbers.push(value);
  }
  while (numbers.length < 3) numbers.push(0);
  const prerelease = preText ? preText.split(".") : [];
  if (prerelease.some((identifier) => identifier.length === 0)) return null;
  return {
    core: [numbers[0] ?? 0, numbers[1] ?? 0, numbers[2] ?? 0],
    prerelease,
  };
};

const comparePrerelease = (left: string[], right: string[]): number => {
  if (!left.length && !right.length) return 0;
  if (!left.length) return 1;
  if (!right.length) return -1;
  const length = Math.max(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    const a = left[index];
    const b = right[index];
    if (a === undefined) return -1;
    if (b === undefined) return 1;
    const aNumeric = /^\d+$/.test(a);
    const bNumeric = /^\d+$/.test(b);
    if (aNumeric && bNumeric) {
      const diff = Number(a) - Number(b);
      if (diff !== 0) return diff > 0 ? 1 : -1;
    } else if (aNumeric) {
      return -1;
    } else if (bNumeric) {
      return 1;
    } else if (a !== b) {
      return a > b ? 1 : -1;
    }
  }
  return 0;
};

/** True when `latest` is a strictly newer semver than `current`. */
export const isNewerVersion = (latest: string, current: string): boolean => {
  const next = parseVersion(latest);
  const prev = parseVersion(current);
  if (!next || !prev) return false;
  for (let index = 0; index < 3; index += 1) {
    if (next.core[index] !== prev.core[index]) {
      return (next.core[index] ?? 0) > (prev.core[index] ?? 0);
    }
  }
  return comparePrerelease(next.prerelease, prev.prerelease) > 0;
};

/** Hostname without a leading `www.`; falls back to the raw input. */
export const hostOf = (url: string): string => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
};

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;

/** Compact relative time for dense, mono-set metadata. */
export const formatRelativeTime = (timestamp: number, now: number = Date.now()): string => {
  const elapsed = Math.max(0, now - timestamp);
  if (!Number.isFinite(elapsed) || elapsed < MINUTE) return "just now";
  const minutes = Math.floor(elapsed / MINUTE);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(elapsed / HOUR);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(elapsed / DAY);
  if (days < 7) return `${days}d ago`;
  return `${Math.floor(elapsed / WEEK)}w ago`;
};

const cleanOneTag = (raw: string): string =>
  raw.trim().toLowerCase().replace(/^#+/, "").trim().slice(0, 40).trim();

/** Splits comma-separated input into normalized tags (max 40 chars each). */
export const parseTagInput = (raw: string): string[] =>
  raw
    .split(",")
    .map(cleanOneTag)
    .filter((tag) => tag.length > 0);

/** Appends new unique tags after the existing ones, bounded by `max`. */
export const mergeUniqueTags = (existing: string[], added: string[], max = 20): string[] => {
  const limit = Number.isFinite(max) ? Math.max(0, Math.floor(max)) : 20;
  if (limit === 0) return [];
  const seen = new Set<string>();
  const merged: string[] = [];
  for (const raw of [...existing, ...added]) {
    const tag = cleanOneTag(raw);
    if (!tag || seen.has(tag)) continue;
    seen.add(tag);
    merged.push(tag);
    if (merged.length >= limit) break;
  }
  return merged;
};

/** Human-readable summary of an X bookmarks import result. */
export const importSummary = (result: XImportResponse): string => {
  if (!result.ok) return result.error?.trim() || "Could not import bookmarks.";
  const added = result.added ?? 0;
  const skipped = result.skipped ?? 0;
  const where =
    result.target === "local"
      ? "this device"
      : result.target === "legacy"
        ? "the sync-code pond"
        : "the account pond";
  const parts = [`added ${added} ${added === 1 ? "bookmark" : "bookmarks"} to ${where}`];
  if (skipped) parts.push(`${skipped} already there`);
  if (result.syncError) parts.push(`sync failed: ${result.syncError}`);
  return parts.join(" · ");
};

/** Live status text shared by the saved receipt and the settings sync row. */
export const syncStatusText = (
  status: ExtensionStatus | null,
  syncState: SyncStateSnapshot,
  pendingSyncCount: number,
  now: number = Date.now(),
): string => {
  if (syncState.state === "syncing") return "syncing…";
  if (syncState.state === "error") return syncState.error?.trim() || "sync failed";
  if (!status) return "checking sync…";
  if (status.target === "local") return "saved on this device";
  if (status.account?.status === "revoked" || syncState.outcome === "revoked") {
    return "revoked — reconnect in settings";
  }
  if (status.account?.locked || syncState.outcome === "locked") {
    return "locked — unlock in settings";
  }
  if (pendingSyncCount > 0) {
    return `${pendingSyncCount} ${pendingSyncCount === 1 ? "drop" : "drops"} waiting to sync`;
  }
  if (syncState.lastSyncedAt) return `synced ${formatRelativeTime(syncState.lastSyncedAt, now)}`;
  return "synced";
};
