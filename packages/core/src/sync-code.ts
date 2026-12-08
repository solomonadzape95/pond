const PREFIX = "pinboard://";

export type SyncCodeParts = {
  boardId: string;
  syncSecret: string;
};

export const encodeSyncCode = (parts: SyncCodeParts): string =>
  `${PREFIX}${parts.boardId}.${parts.syncSecret}`;

export const parseSyncCode = (code: string): SyncCodeParts => {
  const trimmed = code.trim();
  if (!trimmed.startsWith(PREFIX)) {
    throw new Error("Sync code must start with pinboard://");
  }
  const [boardId, syncSecret, ...rest] = trimmed.slice(PREFIX.length).split(".");
  if (!boardId || !syncSecret || rest.length > 0) {
    throw new Error("Sync code is malformed");
  }
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(boardId)) {
    throw new Error("Sync code has an invalid board id");
  }
  if (!/^[A-Za-z0-9_-]{16,128}$/.test(syncSecret)) {
    throw new Error("Sync code has an invalid secret");
  }
  return { boardId, syncSecret };
};
