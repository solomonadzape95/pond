import type { CaptureResult } from "./capture";

/** Popup → background requests. Long-running work stays in the background. */
export type ExtensionRequest =
  | { type: "pinboard:capture"; note?: string }
  | { type: "pinboard:status" }
  | { type: "pinboard:connect"; connectCode: string; recoveryCode: string; webUrl: string }
  | { type: "pinboard:unlock"; recoveryCode: string }
  | { type: "pinboard:disconnect" }
  | { type: "pinboard:move-local" }
  | { type: "pinboard:sync" }
  | { type: "pinboard:import-x"; tabId: number; limit: number }
  | { type: "pinboard:bridge-pull" };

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
  tags: string[];
  createdAt: number;
  updatedAt: number;
};

export type { CaptureResult };

const REQUEST_TYPES = new Set<ExtensionRequest["type"]>([
  "pinboard:capture",
  "pinboard:status",
  "pinboard:connect",
  "pinboard:unlock",
  "pinboard:disconnect",
  "pinboard:move-local",
  "pinboard:sync",
  "pinboard:import-x",
  "pinboard:bridge-pull",
]);

export const isExtensionRequest = (value: unknown): value is ExtensionRequest =>
  typeof value === "object" &&
  value !== null &&
  REQUEST_TYPES.has((value as { type?: ExtensionRequest["type"] }).type!);

export const send = <T>(request: ExtensionRequest): Promise<T> =>
  browser.runtime.sendMessage(request) as Promise<T>;
