import "fake-indexeddb/auto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createBoardIdentity, decryptPin, encryptPin, hashAuthToken } from "./crypto";
import { createPinStore } from "./store";
import {
  SyncClient,
  SyncClientError,
  syncStore,
  type SyncAuth,
} from "./sync";
import type { BoardIdentity, Pin, RemoteRecord } from "./types";

const API_BASE = "https://pond.test";

const stores: Array<ReturnType<typeof createPinStore>> = [];
const newStore = () => {
  const store = createPinStore(`sync-test-${crypto.randomUUID()}`);
  stores.push(store);
  return store;
};

type FetchMock = ReturnType<
  typeof vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>
>;

const installFetch = (): FetchMock => {
  const mock = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>();
  vi.stubGlobal("fetch", mock);
  return mock;
};

const jsonResponse = (body: unknown, status = 200, headers: HeadersInit = {}): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });

const noContent = (): Response => new Response(null, { status: 204 });

const callOf = (mock: FetchMock, index = 0): { url: string; init: RequestInit } => {
  const call = mock.mock.calls[index];
  if (!call) throw new Error(`Expected fetch call ${index}`);
  return { url: String(call[0]), init: call[1] ?? {} };
};

const bodyOf = (init: RequestInit): unknown => {
  if (typeof init.body !== "string") return undefined;
  return JSON.parse(init.body) as unknown;
};

const headersOf = (init: RequestInit): Headers => new Headers(init.headers);

const pin = (overrides: Partial<Pin> = {}): Pin => ({
  id: "pin-1",
  url: "https://example.com",
  urlCanonical: "https://example.com/",
  domain: "example.com",
  title: "Example",
  description: "A pin",
  summary: "A pin",
  tags: ["testing"],
  status: "ready",
  createdAt: 1,
  updatedAt: 100,
  dirty: 1,
  ...overrides,
});

const errorOf = async (promise: Promise<unknown>): Promise<SyncClientError> => {
  try {
    await promise;
  } catch (error) {
    if (error instanceof SyncClientError) return error;
    throw error;
  }
  throw new Error("Expected the sync call to reject");
};

const sessionClient = (identity: BoardIdentity): SyncClient =>
  new SyncClient(
    { mode: "session", boardId: identity.boardId },
    API_BASE,
    identity.encryptionKey,
  );

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await Promise.all(stores.splice(0).map((store) => store.db.delete()));
});

describe("legacy sync auth", () => {
  it("registers with the auth hash exactly as before", async () => {
    const identity = await createBoardIdentity();
    const fetchMock = installFetch();
    fetchMock.mockResolvedValueOnce(noContent());

    await new SyncClient(identity, API_BASE).register();

    const { url, init } = callOf(fetchMock);
    expect(url).toBe(`${API_BASE}/api/boards/${identity.boardId}`);
    expect(init.method).toBe("PUT");
    expect(bodyOf(init)).toEqual({ authHash: await hashAuthToken(identity.authToken) });
    expect(headersOf(init).get("content-type")).toBe("application/json");
    // Registration is body-authenticated; the legacy bearer is only used for
    // record requests.
    expect(headersOf(init).get("authorization")).toBeNull();
  });

  it("uses an explicit legacy SyncAuth hash without re-deriving it", async () => {
    const identity = await createBoardIdentity();
    const authHash = await hashAuthToken(identity.authToken);
    const fetchMock = installFetch();
    fetchMock.mockResolvedValueOnce(noContent());

    const auth: SyncAuth = {
      mode: "legacy",
      boardId: identity.boardId,
      authToken: identity.authToken,
      authHash,
    };
    await new SyncClient(auth, API_BASE, identity.encryptionKey).register();

    expect(bodyOf(callOf(fetchMock).init)).toEqual({ authHash });
    expect(callOf(fetchMock).init.credentials).toBe("omit");
  });

  it("pulls and pushes with the legacy bearer token", async () => {
    const identity = await createBoardIdentity();
    const fetchMock = installFetch();
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ records: [], seq: 4 }))
      .mockResolvedValueOnce(jsonResponse({ accepted: 1 }));

    const client = new SyncClient(identity, API_BASE);
    await expect(client.pull(2)).resolves.toEqual({ pins: [], seq: 4 });
    await client.push([pin()]);

    const pull = callOf(fetchMock, 0);
    expect(pull.url).toBe(`${API_BASE}/api/boards/${identity.boardId}/records?sinceSeq=2`);
    expect(headersOf(pull.init).get("authorization")).toBe(`Bearer ${identity.authToken}`);
    expect(pull.init.credentials).toBe("omit");

    const push = callOf(fetchMock, 1);
    expect(push.url).toBe(`${API_BASE}/api/boards/${identity.boardId}/records`);
    expect(push.init.method).toBe("POST");
    expect(headersOf(push.init).get("authorization")).toBe(`Bearer ${identity.authToken}`);
    expect(bodyOf(push.init)).toMatchObject({ records: [{ id: "pin-1", updatedAt: 100 }] });
  });

  it("keeps the existing syncStore register/pull/push flow", async () => {
    const identity = await createBoardIdentity();
    const store = newStore();
    await store.put(pin());
    const fetchMock = installFetch();
    fetchMock
      .mockResolvedValueOnce(noContent())
      .mockResolvedValueOnce(jsonResponse({ records: [], seq: 0 }))
      .mockResolvedValueOnce(jsonResponse({ accepted: 1 }));

    const result = await syncStore(store, identity, API_BASE);

    expect(result).toEqual({ pulled: 0, pushed: 1, skipped: 0 });
    expect((await store.get("pin-1"))?.dirty).toBe(0);
    expect(fetchMock.mock.calls.map((call) => call[1]?.method ?? "GET")).toEqual([
      "PUT",
      "GET",
      "POST",
    ]);
  });
});

describe("session sync auth", () => {
  it("does not register and sends same-origin credentials with no bearer", async () => {
    const identity = await createBoardIdentity();
    const remote = await encryptPin(
      pin({ id: "remote-1", title: "Remote", dirty: undefined }),
      identity.encryptionKey,
    );
    const fetchMock = installFetch();
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ records: [remote], seq: 7 }))
      .mockResolvedValueOnce(jsonResponse({ accepted: 1 }));

    const client = sessionClient(identity);
    await client.register();
    expect(fetchMock).not.toHaveBeenCalled();

    const pulled = await client.pull(3);
    expect(pulled.seq).toBe(7);
    expect(pulled.pins.map((item) => item.title)).toEqual(["Remote"]);
    await client.push([pin()]);

    const pull = callOf(fetchMock, 0);
    expect(pull.url).toBe(`${API_BASE}/api/boards/${identity.boardId}/records?sinceSeq=3`);
    expect(pull.init.credentials).toBe("same-origin");
    expect(headersOf(pull.init).get("authorization")).toBeNull();

    const push = callOf(fetchMock, 1);
    expect(push.init.credentials).toBe("same-origin");
    expect(headersOf(push.init).get("authorization")).toBeNull();
  });

  it("syncs a store without a register request", async () => {
    const identity = await createBoardIdentity();
    const store = newStore();
    const fetchMock = installFetch();
    fetchMock.mockResolvedValueOnce(jsonResponse({ records: [], seq: 0 }));

    const auth: SyncAuth = { mode: "session", boardId: identity.boardId };
    const result = await syncStore(store, auth, API_BASE, identity.encryptionKey);

    expect(result).toEqual({ pulled: 0, pushed: 0, skipped: 0 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const only = callOf(fetchMock);
    expect(only.init.method).toBeUndefined();
    expect(only.init.credentials).toBe("same-origin");
  });
});

describe("device sync auth", () => {
  it("does not register and sends the device bearer token", async () => {
    const identity = await createBoardIdentity();
    const fetchMock = installFetch();
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ records: [], seq: 2 }))
      .mockResolvedValueOnce(jsonResponse({ accepted: 1 }));

    const auth: SyncAuth = {
      mode: "device",
      boardId: identity.boardId,
      deviceToken: "pond_dev_token",
    };
    const client = new SyncClient(auth, API_BASE, identity.encryptionKey);
    await client.register();
    expect(fetchMock).not.toHaveBeenCalled();

    await expect(client.pull(0)).resolves.toEqual({ pins: [], seq: 2 });
    await client.push([pin()]);

    const pull = callOf(fetchMock, 0);
    expect(pull.url).toBe(`${API_BASE}/api/boards/${identity.boardId}/records?sinceSeq=0`);
    expect(headersOf(pull.init).get("authorization")).toBe("Bearer pond_dev_token");
    expect(pull.init.credentials).toBe("omit");

    const push = callOf(fetchMock, 1);
    expect(push.init.method).toBe("POST");
    expect(headersOf(push.init).get("authorization")).toBe("Bearer pond_dev_token");
  });
});

describe("typed sync errors", () => {
  it("maps 401 to unauthorized while remaining an Error", async () => {
    const identity = await createBoardIdentity();
    const fetchMock = installFetch();
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: "unauthorized" }, 401));

    const error = await errorOf(sessionClient(identity).pull(0));

    expect(error).toBeInstanceOf(Error);
    expect(error).toBeInstanceOf(SyncClientError);
    expect(error.code).toBe("unauthorized");
    expect(error.status).toBe(401);
    expect(error.retryable).toBe(false);
  });

  it("maps a generic 403 to forbidden", async () => {
    const identity = await createBoardIdentity();
    const fetchMock = installFetch();
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: "forbidden" }, 403));

    const error = await errorOf(sessionClient(identity).pull(0));

    expect(error.code).toBe("forbidden");
    expect(error.status).toBe(403);
  });

  it("maps a 403 that indicates revocation to revoked", async () => {
    const identity = await createBoardIdentity();
    const fetchMock = installFetch();
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: "device token was revoked" }, 403));

    const error = await errorOf(sessionClient(identity).pull(0));

    expect(error.code).toBe("revoked");
    expect(error.status).toBe(403);
  });

  it("maps a revoked header to revoked", async () => {
    const identity = await createBoardIdentity();
    const fetchMock = installFetch();
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ error: "forbidden" }, 403, { "x-device-status": "revoked" }),
    );

    const error = await errorOf(sessionClient(identity).pull(0));

    expect(error.code).toBe("revoked");
  });

  it("maps 409/min-seq to a typed min-seq error with the server cursor", async () => {
    const identity = await createBoardIdentity();
    const fetchMock = installFetch();
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: "min-seq", minSeq: 42 }, 409));

    const error = await errorOf(sessionClient(identity).pull(10));

    expect(error.code).toBe("min-seq");
    expect(error.status).toBe(409);
    expect(error.minSeq).toBe(42);
  });

  it("maps 429 to a retryable error with Retry-After", async () => {
    const identity = await createBoardIdentity();
    const fetchMock = installFetch();
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ error: "too many requests" }, 429, { "retry-after": "12" }),
    );

    const error = await errorOf(sessionClient(identity).pull(0));

    expect(error.code).toBe("unknown");
    expect(error.status).toBe(429);
    expect(error.retryable).toBe(true);
    expect(error.retryAfter).toBe(12);
  });

  it("maps 507 to a quota failure", async () => {
    const identity = await createBoardIdentity();
    const fetchMock = installFetch();
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: "quota exceeded" }, 507));

    const error = await errorOf(sessionClient(identity).push([pin()]));

    expect(error.code).toBe("unknown");
    expect(error.status).toBe(507);
    expect(error.quotaExceeded).toBe(true);
  });

  it("maps fetch failures to a retryable network error", async () => {
    const identity = await createBoardIdentity();
    const fetchMock = installFetch();
    fetchMock.mockRejectedValueOnce(new TypeError("failed to fetch"));

    const error = await errorOf(sessionClient(identity).pull(0));

    expect(error.code).toBe("network");
    expect(error.status).toBeUndefined();
    expect(error.retryable).toBe(true);
    expect(error.detail).toBe("failed to fetch");
  });
});

describe("parallel crypto batches", () => {
  it("pushes and pulls 70 pins in order across crypto chunks", async () => {
    const identity = await createBoardIdentity();
    const pins = Array.from({ length: 70 }, (_, index) =>
      pin({
        id: `pin-${index}`,
        url: `https://example.com/${index}`,
        urlCanonical: `https://example.com/${index}`,
        title: `Pin ${index}`,
        description: `Item ${index}`,
        summary: `Item ${index}`,
        createdAt: 10 + index,
        updatedAt: 100 + index,
      }),
    );
    const fetchMock = installFetch();
    fetchMock.mockResolvedValue(jsonResponse({ accepted: 1 }));

    const client = sessionClient(identity);
    await client.push(pins);

    const postCalls = fetchMock.mock.calls.filter((call) => call[1]?.method === "POST");
    expect(postCalls.length).toBeGreaterThanOrEqual(1);
    const pushedRecords = postCalls.flatMap((call) => {
      const body = bodyOf(call[1] ?? {}) as { records?: RemoteRecord[] };
      return body.records ?? [];
    });
    expect(pushedRecords.map((record) => record.id)).toEqual(pins.map((item) => item.id));
    const decrypted = await Promise.all(
      pushedRecords.map((record) => decryptPin(record, identity.encryptionKey)),
    );
    expect(decrypted.map((item) => item.title)).toEqual(pins.map((item) => item.title));

    fetchMock.mockClear();
    const corruptedIndices = new Set([13, 45]);
    const remoteRecords = pushedRecords.map((record, index) =>
      corruptedIndices.has(index) ? { ...record, ciphertext: `corrupted-${index}` } : record,
    );
    fetchMock.mockResolvedValueOnce(jsonResponse({ records: remoteRecords, seq: 9 }));

    const pulled = await client.pull(0);

    expect(pulled.seq).toBe(9);
    expect(pulled.pins.map((item) => item.id)).toEqual(
      pins.filter((_, index) => !corruptedIndices.has(index)).map((item) => item.id),
    );
    expect(pulled.pins.map((item) => item.title)).toEqual(
      pins.filter((_, index) => !corruptedIndices.has(index)).map((item) => item.title),
    );
  });

  it("skips a corrupted record in a parallel pull batch without failing valid ones", async () => {
    const identity = await createBoardIdentity();
    const pins = Array.from({ length: 40 }, (_, index) =>
      pin({
        id: `pin-${index}`,
        url: `https://example.com/${index}`,
        urlCanonical: `https://example.com/${index}`,
        title: `Pin ${index}`,
      }),
    );
    const records = await Promise.all(
      pins.map((item) => encryptPin(item, identity.encryptionKey)),
    );
    const remote = [...records];
    const broken = records[5];
    if (!broken) throw new Error("Expected encrypted record");
    remote[5] = { ...broken, ciphertext: "broken" };
    const fetchMock = installFetch();
    fetchMock.mockResolvedValueOnce(jsonResponse({ records: remote, seq: 3 }));

    const pulled = await sessionClient(identity).pull(0);

    expect(pulled.pins.map((item) => item.id)).toEqual(
      pins.filter((_, index) => index !== 5).map((item) => item.id),
    );
  });

  it("caps each push POST request at 500 records even when under the byte limit", async () => {
    const identity = await createBoardIdentity();
    const pins = Array.from({ length: 550 }, (_, index) =>
      pin({
        id: `p${index}`,
        url: `https://x.com/u/status/${index}`,
        urlCanonical: `https://x.com/u/status/${index}`,
        title: `T${index}`,
        description: "",
        summary: "",
        tags: [],
        createdAt: 10 + index,
        updatedAt: 100 + index,
      }),
    );
    const fetchMock = installFetch();
    fetchMock.mockResolvedValue(jsonResponse({ accepted: 1 }));

    await sessionClient(identity).push(pins);

    const postCalls = fetchMock.mock.calls.filter((call) => call[1]?.method === "POST");
    expect(postCalls.length).toBeGreaterThanOrEqual(2);
    const counts = postCalls.map((call) => {
      const body = bodyOf(call[1] ?? {}) as { records?: RemoteRecord[] };
      return body.records?.length ?? 0;
    });
    expect(Math.max(...counts)).toBeLessThanOrEqual(500);
    expect(counts.reduce((sum, count) => sum + count, 0)).toBe(550);
  });
});
