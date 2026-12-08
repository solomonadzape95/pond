import { afterEach, describe, expect, it, vi } from "vitest";
import type { WrapBlob } from "@pinboard/core";
import {
  ApiError,
  apiFetch,
  createPond,
  deleteAccount,
  getAccountPond,
  listDeviceTokens,
  putPondKeys,
} from "./api";

const jsonResponse = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("apiFetch", () => {
  it("uses same-origin credentials and returns parsed JSON", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ pond: null }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(getAccountPond()).resolves.toBeNull();

    const [path, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(path).toBe("/api/ponds");
    expect(init.credentials).toBe("same-origin");
  });

  it("maps 401 to a typed unauthorized error", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ error: "unauthorized" }, 401)));

    await expect(getAccountPond()).rejects.toMatchObject({
      name: "ApiError",
      status: 401,
      code: "unauthorized",
      message: "unauthorized",
    });
  });

  it("maps 409 and 429 to stable codes", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ error: "account already has a pond" }, 409)),
    );
    await expect(getAccountPond()).rejects.toMatchObject({
      status: 409,
      code: "conflict",
      message: "account already has a pond",
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ error: "too many requests" }, 429)),
    );
    await expect(getAccountPond()).rejects.toMatchObject({
      status: 429,
      code: "rate_limited",
    });
  });

  it("prefers a server-provided error code and message", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse({ code: "SESSION_EXPIRED", message: "Please sign in again" }, 400),
      ),
    );

    const error = await getAccountPond().catch((cause: unknown) => cause);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 400,
      code: "SESSION_EXPIRED",
      message: "Please sign in again",
    });
  });

  it("keeps a non-JSON error body as the message", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("upstream unavailable", { status: 502 })),
    );

    await expect(getAccountPond()).rejects.toMatchObject({
      status: 502,
      code: "http_error",
      message: "upstream unavailable",
    });
  });

  it("reports transport failures as a network ApiError", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("fetch failed");
      }),
    );

    await expect(getAccountPond()).rejects.toMatchObject({
      status: 0,
      code: "network",
      message: "fetch failed",
    });
  });

  it("returns undefined for 204 responses", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 204 })));
    await expect(apiFetch<void>("/api/devices/id", { method: "DELETE" })).resolves.toBeUndefined();
  });
});

describe("request wrappers", () => {
  it("posts a JSON body for createPond", async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({
        pond: {
          id: "board1",
          name: "Focus",
          state: "synced",
          keyVersion: 0,
          bytesUsed: 0,
          claimedAt: null,
          createdAt: 1,
        },
      }, 201),
    );
    vi.stubGlobal("fetch", fetchMock);

    await createPond("Focus");

    const [path, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(path).toBe("/api/ponds");
    expect(init.method).toBe("POST");
    expect(new Headers(init.headers).get("content-type")).toBe("application/json");
    expect(JSON.parse(String(init.body))).toEqual({ name: "Focus" });
  });

  it("sends wrapped keys unchanged", async () => {
    const wraps: WrapBlob[] = [
      {
        version: 1,
        kdf: "recovery-hkdf-sha256",
        kdfSalt: "salt",
        nonce: "nonce",
        wrappedKey: "wrapped",
      },
    ];
    const fetchMock = vi.fn(async () => jsonResponse({ boardId: "b", keyVersion: 1, keys: [] }));
    vi.stubGlobal("fetch", fetchMock);

    await putPondKeys(wraps);

    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toEqual({ wraps });
  });

  it("normalizes nullable device timestamps and keeps server fields", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse({
          devices: [
            {
              id: "device1",
              boardId: "board1",
              label: "Laptop",
              createdAt: 10,
              lastSeenAt: null,
              expiresAt: null,
              revokedAt: null,
            },
          ],
        }),
      ),
    );

    await expect(listDeviceTokens()).resolves.toEqual([
      { id: "device1", boardId: "board1", label: "Laptop", createdAt: 10 },
    ]);
  });

  it("uses the expected account lifecycle paths", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ deleted: true }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(deleteAccount()).resolves.toEqual({ deleted: true });

    const [path, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(path).toBe("/api/account");
    expect(init.method).toBe("DELETE");
  });
});
