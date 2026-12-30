export type PinStatus = "pending" | "ready" | "failed";

export type Pin = {
  id: string;
  pondId?: string;
  url: string;
  urlCanonical: string;
  domain: string;
  title: string;
  description: string;
  summary: string;
  tags: string[];
  favicon?: string;
  image?: string;
  note?: string;
  selection?: string;
  embedding?: number[];
  embeddingModel?: string;
  status: PinStatus;
  createdAt: number;
  updatedAt: number;
  deleted?: boolean;
  dirty?: 0 | 1;
  unread?: boolean;
  archived?: boolean;
  readerText?: string;
};

export type RemoteRecord = {
  id: string;
  updatedAt: number;
  deleted: boolean;
  nonce: string;
  ciphertext: string;
};

/** Legacy sync-capable identity. New local ponds do not have one. */
export type BoardIdentity = {
  boardId: string;
  syncSecret: string;
  authToken: string;
  encryptionKey: CryptoKey;
  syncCode: string;
};

export type PondMode = "local" | "synced";

/**
 * A local pond has no server row. A synced pond points at the server board id;
 * `ownerUserId` is absent on legacy boards that have not been claimed yet.
 */
export type PondLink =
  | { mode: "local" }
  | { mode: "synced"; boardId: string; ownerUserId?: string };

export type Pond = {
  id: string;
  name: string;
  createdAt: number;
  link: PondLink;
  archivedAt?: number;
};

export type PondRegistry = {
  version: 1;
  activePondId: string;
  ponds: Pond[];
};

/**
 * Runtime/UI pond state. `local` is device-only; `locked` needs a key unlock;
 * `ready` is unlocked; `syncing`/`offline`/`error` describe sync activity.
 */
export type PondStatus = "local" | "locked" | "ready" | "syncing" | "offline" | "error";

/** What to do with local drops when signing into an account that has a pond. */
export type PondMergeChoice = "merge" | "separate";

/**
 * Transport-agnostic web link request. `upgrade` converts the local pond in
 * place; `merge`/`separate` require the existing synced pond's registry id.
 */
export type LinkPondRequest =
  | { localPondId: string; choice: "upgrade" }
  | { localPondId: string; choice: PondMergeChoice; targetPondId: string };

export type LinkPondResult = {
  /** Pond that should be active after linking; equals localPondId on upgrade. */
  activePondId: string;
  /** Server board id now linked to the active pond. */
  boardId: string;
  /** Local pond archived after a confirmed merge. */
  archivedPondId?: string;
  /** Drops merged into the target and dropped as duplicates; 0 otherwise. */
  merged: number;
  skipped: number;
};

/** Client-facing device summary. Tokens and their hashes stay server-side. */
export type DeviceTokenSummary = {
  id: string;
  label: string;
  lastSeenAt?: number;
  expiresAt?: number;
  revokedAt?: number;
};

export type CapturedPage = {
  url: string;
  title: string;
  description?: string;
  image?: string;
  favicon?: string;
  selection?: string;
  note?: string;
  unread?: boolean;
  archived?: boolean;
  readerText?: string;
  tags?: string[];
  createdAt?: number;
};

export type BoardStats = {
  total: number;
  ready: number;
  pending: number;
  tags: Array<{ label: string; count: number }>;
};

export type GraphNode = {
  id: string;
  label: string;
  domain: string;
  tags: string[];
  size: number;
  color: string;
};

export type GraphEdge = {
  source: string;
  target: string;
  weight: number;
  kind: "tag" | "semantic";
};

export type GraphData = {
  nodes: GraphNode[];
  edges: GraphEdge[];
};

export type SyncErrorCode =
  | "unauthorized"
  | "forbidden"
  | "revoked"
  | "min-seq"
  | "network"
  | "unknown";

export type SyncError = {
  code: SyncErrorCode;
  message: string;
  retryable?: boolean;
};

export type SyncResult = {
  pulled: number;
  pushed: number;
  skipped: number;
};

export type PullResult = {
  pins: Pin[];
  seq: number;
};
