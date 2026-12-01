import { decryptPin, encryptPin, hashAuthToken } from "./crypto";
import type { BoardIdentity, Pin, PullResult, RemoteRecord, SyncResult } from "./types";
import { syncLocalStore, type LocalPin, type PinStore } from "./store";

const jsonHeaders = { "content-type": "application/json" };
const REQUEST_TIMEOUT_MS = 15_000;
const MAX_BATCH_BYTES = 400_000;

const authHeaders = (identity: BoardIdentity) => ({
  ...jsonHeaders,
  authorization: `Bearer ${identity.authToken}`,
});

const signal = () => AbortSignal.timeout(REQUEST_TIMEOUT_MS);

export class SyncClient {
  private registered = false;

  constructor(
    private readonly identity: BoardIdentity,
    private readonly apiBase: string,
  ) {}

  private url(path: string): string {
    return `${this.apiBase.replace(/\/+$/, "")}${path}`;
  }

  async register(): Promise<void> {
    if (this.registered) return;
    const response = await fetch(this.url(`/api/boards/${this.identity.boardId}`), {
      method: "PUT",
      headers: jsonHeaders,
      body: JSON.stringify({ authHash: await hashAuthToken(this.identity.authToken) }),
      signal: signal(),
    });
    if (!response.ok) throw new Error(`Could not register board (${response.status})`);
    this.registered = true;
  }

  async pull(sinceSeq: number): Promise<PullResult> {
    const response = await fetch(
      this.url(`/api/boards/${this.identity.boardId}/records?sinceSeq=${encodeURIComponent(sinceSeq)}`),
      { headers: authHeaders(this.identity), signal: signal() },
    );
    if (!response.ok) throw new Error(`Could not pull records (${response.status})`);
    const payload = (await response.json()) as { records: RemoteRecord[]; seq: number };
    const pins: Pin[] = [];
    for (const record of payload.records) {
      try {
        pins.push(await decryptPin(record, this.identity.encryptionKey));
      } catch {
        // Malformed records are skipped rather than crashing the whole board.
      }
    }
    return { pins, seq: payload.seq };
  }

  async push(pins: LocalPin[]): Promise<void> {
    if (!pins.length) return;
    const records: RemoteRecord[] = [];
    for (const pin of pins) records.push(await encryptPin(pin, this.identity.encryptionKey));

    let batch: RemoteRecord[] = [];
    let bytes = 0;
    const flush = async () => {
      if (!batch.length) return;
      const response = await fetch(this.url(`/api/boards/${this.identity.boardId}/records`), {
        method: "POST",
        headers: authHeaders(this.identity),
        body: JSON.stringify({ records: batch }),
        signal: signal(),
      });
      if (!response.ok) throw new Error(`Could not push records (${response.status})`);
      batch = [];
      bytes = 0;
    };

    for (const record of records) {
      const size = record.nonce.length + record.ciphertext.length + 160;
      if (batch.length && bytes + size > MAX_BATCH_BYTES) await flush();
      batch.push(record);
      bytes += size;
    }
    await flush();
  }
}

export const syncStore = async (
  store: PinStore,
  identity: BoardIdentity,
  apiBase: string,
): Promise<SyncResult> => {
  const client = new SyncClient(identity, apiBase);
  await client.register();
  return syncLocalStore(store, identity.boardId, {
    pull: (sinceSeq) => client.pull(sinceSeq),
    push: (pins) => client.push(pins),
  });
};
