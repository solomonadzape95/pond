export type PinStatus = "pending" | "ready" | "failed";

export type Pin = {
  id: string;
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
};

export type RemoteRecord = {
  id: string;
  updatedAt: number;
  deleted: boolean;
  nonce: string;
  ciphertext: string;
};

export type BoardIdentity = {
  boardId: string;
  syncSecret: string;
  authToken: string;
  encryptionKey: CryptoKey;
  syncCode: string;
};

export type CapturedPage = {
  url: string;
  title: string;
  description?: string;
  image?: string;
  favicon?: string;
  selection?: string;
  note?: string;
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

export type SyncResult = {
  pulled: number;
  pushed: number;
  skipped: number;
};

export type PullResult = {
  pins: Pin[];
  seq: number;
};
