import type { ExtensionStatus, SyncStateSnapshot, XImportResponse } from "./messages";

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
