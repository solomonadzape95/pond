import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bytesToBase64Url, encodePairCode } from "@pinboard/core";
import { accountDek, connectWithPairCode, pairDirect } from "@/src/account";
import { accountPondId, getSettings } from "@/src/settings";
import { keyring } from "@/src/store";

const WEB_URL = "https://pond.test";
const CONNECT_CODE = "AbCdEfGhIjKlMnOpQrStUvWxYz012345";
const DEK_BYTES = new Uint8Array(32).fill(7);
const DEK = bytesToBase64Url(DEK_BYTES);

let kv: Map<string, unknown>;
let fetchMock: ReturnType<typeof vi.fn>;

const createStorage = () => {
  const clone = <T>(value: T): T => (value === undefined ? value : structuredClone(value));
  return {
    get: async (keys?: string | string[] | Record<string, unknown> | null) => {
      const out: Record<string, unknown> = {};
      if (keys === undefined || keys === null) {
        for (const [key, value] of kv) out[key] = clone(value);
        return out;
      }
      if (typeof keys === "string") {
        if (kv.has(keys)) out[keys] = clone(kv.get(keys));
        return out;
      }
      if (Array.isArray(keys)) {
        for (const key of keys) if (kv.has(key)) out[key] = clone(kv.get(key));
        return out;
      }
      for (const [key, fallback] of Object.entries(keys)) {
        out[key] = kv.has(key) ? clone(kv.get(key)) : fallback;
      }
      return out;
    },
    set: async (values: Record<string, unknown>) => {
      for (const [key, value] of Object.entries(values)) kv.set(key, clone(value));
    },
    remove: async (keys: string | string[]) => {
      for (const key of Array.isArray(keys) ? keys : [keys]) kv.delete(key);
    },
  };
};

const jsonResponse = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

const redeemResponse = (
  boardId: string,
  label = "pond extension · Browser",
): Response =>
  jsonResponse({
    token: "device-token",
    boardId,
    device: { id: "device-1", label },
  });

beforeEach(() => {
  kv = new Map();
  fetchMock = vi.fn();
  vi.stubGlobal("browser", {
    storage: {
      local: createStorage(),
      onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
    },
  });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("pairDirect", () => {
  it("redeems the connect code, seals the pond key, and saves the account", async () => {
    const boardId = "board-pair-direct";
    fetchMock.mockResolvedValueOnce(redeemResponse(boardId));

    await expect(
      pairDirect({
        code: `  ${CONNECT_CODE}  `,
        dek: DEK,
        webUrl: "https://POND.test/some/path///",
      }),
    ).resolves.toEqual({ label: "pond extension · Browser" });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://pond.test/api/devices/connect/redeem");
    expect(init.method).toBe("POST");
    expect(init.credentials).toBe("omit");
    expect(JSON.parse(String(init.body))).toEqual({
      code: CONNECT_CODE,
      label: "pond extension · Browser",
    });

    const settings = await getSettings();
    expect(settings.webUrl).toBe("https://pond.test");
    expect(settings.account).toMatchObject({
      boardId,
      deviceToken: "device-token",
      deviceId: "device-1",
      label: "pond extension · Browser",
      pondId: accountPondId(boardId),
      status: "ok",
    });
    expect(await accountDek(settings.account!)).toBe(DEK);
    expect(await keyring.unsealDek(accountPondId(boardId))).toEqual(DEK_BYTES);
  });

  it("rejects an invalid or non-canonical pond key before contacting the server", async () => {
    await expect(
      pairDirect({ code: CONNECT_CODE, dek: "short", webUrl: WEB_URL }),
    ).rejects.toMatchObject({ name: "AccountError", code: "invalid_input" });

    const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    const badLast = alphabet[alphabet.indexOf(DEK.slice(-1)) ^ 1]!;
    await expect(
      pairDirect({
        code: CONNECT_CODE,
        dek: `${DEK.slice(0, 42)}${badLast}`,
        webUrl: WEB_URL,
      }),
    ).rejects.toMatchObject({ name: "AccountError", code: "invalid_input" });

    expect(fetchMock).not.toHaveBeenCalled();
    expect((await getSettings()).account).toBeNull();
  });

  it("rejects a short connect code without contacting the server", async () => {
    await expect(
      pairDirect({ code: "too-short", dek: DEK, webUrl: WEB_URL }),
    ).rejects.toMatchObject({ name: "AccountError", code: "invalid_connect_code" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("maps a revoked or expired connect code (401) to a friendly error", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: "invalid" }, 401));

    await expect(
      pairDirect({ code: CONNECT_CODE, dek: DEK, webUrl: WEB_URL }),
    ).rejects.toMatchObject({
      name: "AccountError",
      code: "invalid_connect_code",
      message: "That connect code is wrong, used, or expired. Make a new one in the pond.",
    });

    expect((await getSettings()).account).toBeNull();
  });

  it("fails cleanly when this browser cannot seal the pond key", async () => {
    fetchMock.mockResolvedValueOnce(redeemResponse("board-seal-fail"));
    vi.spyOn(keyring, "sealDek").mockResolvedValueOnce(false);

    await expect(
      pairDirect({ code: CONNECT_CODE, dek: DEK, webUrl: WEB_URL }),
    ).rejects.toMatchObject({
      name: "AccountError",
      code: "server",
      message: "This browser could not store the pond key.",
    });

    expect((await getSettings()).account).toBeNull();
  });
});

describe("connectWithPairCode", () => {
  it("connects with a valid pond-pair:// code", async () => {
    const boardId = "board-pair-code";
    fetchMock.mockResolvedValueOnce(
      redeemResponse(boardId, "pond extension · Browser"),
    );
    const code = encodePairCode({
      webUrl: WEB_URL,
      connectCode: CONNECT_CODE,
      dek: DEK,
    });

    await expect(connectWithPairCode(`  ${code}\n`)).resolves.toEqual({
      label: "pond extension · Browser",
    });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${WEB_URL}/api/devices/connect/redeem`);
    expect(JSON.parse(String(init.body))).toEqual({
      code: CONNECT_CODE,
      label: "pond extension · Browser",
    });
    expect(await accountDek((await getSettings()).account!)).toBe(DEK);
  });

  it("rejects a malformed pair code without contacting the server", async () => {
    await expect(connectWithPairCode("https://pond.test")).rejects.toMatchObject({
      name: "AccountError",
      code: "invalid_input",
    });
    await expect(connectWithPairCode("")).rejects.toMatchObject({
      name: "AccountError",
      code: "invalid_input",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
