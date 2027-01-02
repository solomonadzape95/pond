import type { CaptureResult } from "./capture";

export type PinSummary = {
  id: string;
  url: string;
  urlCanonical: string;
  domain: string;
  title: string;
  description: string;
  image?: string;
  favicon?: string;
  note?: string;
  selection?: string;
  unread?: boolean;
  tags: string[];
  createdAt: number;
  updatedAt: number;
};

export type SyncStateSnapshot = {
  state: "idle" | "syncing" | "error";
  lastSyncedAt?: number;
  error?: string;
  outcome?: "synced" | "local" | "locked" | "revoked";
};

export type ImportProgress = {
  found: number;
  limit: number;
  updatedAt: number;
};

export type UpdateNotice = {
  version: string;
  downloadUrl: string;
  updaterCommand: string;
  checkedAt: number;
};

export type PopupInitData = {
  status: ExtensionStatus;
  existingPin: PinSummary | null;
  relatedPins: PinSummary[];
  suggestedTags: string[];
  selection: string;
  totalDrops: number;
  pendingSyncCount: number;
  syncState: SyncStateSnapshot;
  lastImport: XImportResponse | null;
  importRunning: boolean;
  importProgress: ImportProgress | null;
  extensionVersion: string;
  updateAvailable: UpdateNotice | null;
};

/** Popup → background requests. Long-running work stays in the background. */
export type ExtensionRequest =
  | { type: "pinboard:capture"; note?: string; tags?: string[]; unread?: boolean; tabId?: number }
  | { type: "pinboard:status" }
  | { type: "pinboard:init"; tabId?: number; url?: string; title?: string }
  | { type: "pinboard:search"; query: string; limit?: number }
  | { type: "pinboard:related"; pinId: string; limit?: number }
  | { type: "pinboard:update-pin"; id: string; title?: string; note?: string; tags?: string[]; unread?: boolean }
  | { type: "pinboard:delete-pin"; id: string }
  | { type: "pinboard:restore-pin"; id: string }
  | { type: "pinboard:connect"; connectCode: string; recoveryCode: string; webUrl: string }
  | { type: "pinboard:pair-direct"; code: string; dek: string; webUrl: string }
  | { type: "pinboard:pair-code"; pairCode: string }
  | { type: "pinboard:unlock"; recoveryCode: string }
  | { type: "pinboard:disconnect" }
  | { type: "pinboard:move-local" }
  | { type: "pinboard:sync" }
  | { type: "pinboard:import-x"; tabId: number; limit: number }
  | { type: "pinboard:import-progress"; found: number; limit: number }
  | { type: "pinboard:bridge-pull"; since?: number }
  | { type: "pinboard:bridge-push"; drops: unknown }
  | { type: "pinboard:bridge-seen"; origin: string }
  | { type: "pinboard:open-pond"; hash?: string }
  | { type: "pinboard:check-update"; latestVersion?: string; origin?: string };

export type ExtensionStatus = {
  target: "local" | "legacy" | "account";
  webUrl: string;
  localCount: number;
  account: {
    label: string;
    boardId: string;
    status: "ok" | "revoked";
    locked: boolean;
  } | null;
};

export type ActionResult = {
  ok: boolean;
  error?: string;
  /** Set when an action finished but left a follow-up for the user. */
  notice?: string;
  status?: ExtensionStatus;
};

/** Result of an X bookmarks import; also kept as the last import in storage. */
export type XImportResponse = {
  ok: boolean;
  error?: string;
  found?: number;
  added?: number;
  skipped?: number;
  target?: "local" | "legacy" | "account";
  syncError?: string;
  finishedAt: number;
};

export const LAST_IMPORT_KEY = "pinboard.lastImport";

/** Bumped after local captures so an open pond tab pulls new drops. */
export const BRIDGE_TICK_KEY = "pinboard.bridgeTick";

export const SYNC_STATE_KEY = "pinboard.syncState";

/** Latest known newer extension release; cleared once the installed version catches up. */
export const AVAILABLE_UPDATE_KEY = "pinboard.availableUpdate";

export const LAST_UPDATE_CHECK_KEY = "pinboard.lastUpdateCheck";
export { IMPORT_PROGRESS_KEY, IMPORT_RUNNING_KEY } from "./x-bookmarks-url";

/** What the extension hands the web app. The page rebuilds pins from it. */
export type BridgeDrop = {
  id: string;
  url: string;
  title: string;
  description: string;
  image?: string;
  favicon?: string;
  note?: string;
  selection?: string;
  unread?: boolean;
  tags: string[];
  createdAt: number;
  updatedAt: number;
};

export type { CaptureResult };

const REQUEST_TYPES = new Set<ExtensionRequest["type"]>([
  "pinboard:capture",
  "pinboard:status",
  "pinboard:init",
  "pinboard:search",
  "pinboard:related",
  "pinboard:update-pin",
  "pinboard:delete-pin",
  "pinboard:restore-pin",
  "pinboard:connect",
  "pinboard:pair-direct",
  "pinboard:pair-code",
  "pinboard:unlock",
  "pinboard:disconnect",
  "pinboard:move-local",
  "pinboard:sync",
  "pinboard:import-x",
  "pinboard:import-progress",
  "pinboard:bridge-pull",
  "pinboard:bridge-push",
  "pinboard:bridge-seen",
  "pinboard:open-pond",
  "pinboard:check-update",
]);

export const isExtensionRequest = (value: unknown): value is ExtensionRequest =>
  typeof value === "object" &&
  value !== null &&
  REQUEST_TYPES.has((value as { type?: ExtensionRequest["type"] }).type!);

export const send = <T>(request: ExtensionRequest): Promise<T> =>
  browser.runtime.sendMessage(request) as Promise<T>;
