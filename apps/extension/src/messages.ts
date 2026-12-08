import type { CaptureResult } from "./capture";

/** Popup → background requests. Long-running work stays in the background. */
export type ExtensionRequest =
  | { type: "pinboard:capture"; note?: string }
  | { type: "pinboard:status" }
  | { type: "pinboard:connect"; connectCode: string; recoveryCode: string; webUrl: string }
  | { type: "pinboard:unlock"; recoveryCode: string }
  | { type: "pinboard:disconnect" }
  | { type: "pinboard:move-local" }
  | { type: "pinboard:sync" };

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

export type { CaptureResult };

const REQUEST_TYPES = new Set<ExtensionRequest["type"]>([
  "pinboard:capture",
  "pinboard:status",
  "pinboard:connect",
  "pinboard:unlock",
  "pinboard:disconnect",
  "pinboard:move-local",
  "pinboard:sync",
]);

export const isExtensionRequest = (value: unknown): value is ExtensionRequest =>
  typeof value === "object" &&
  value !== null &&
  REQUEST_TYPES.has((value as { type?: ExtensionRequest["type"] }).type!);

export const send = <T>(request: ExtensionRequest): Promise<T> =>
  browser.runtime.sendMessage(request) as Promise<T>;
