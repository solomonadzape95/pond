import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  accountPondId,
  adoptLocalWebUrl,
  DEFAULT_SETTINGS,
  getSettings,
  isLocalOrigin,
  legacyPondId,
  normalizeWebUrl,
  saveSettings,
  updateSettings,
  type ExtensionSettings,
} from "@/src/settings";

const createStorageBrowser = () => {
  const data = new Map<string, unknown>();
  const clone = <T>(value: T): T => (value === undefined ? value : structuredClone(value));
  const local = {
    get: async (keys?: string | string[] | Record<string, unknown> | null) => {
      const out: Record<string, unknown> = {};
      if (keys === undefined || keys === null) {
        for (const [key, value] of data) out[key] = clone(value);
        return out;
      }
      if (typeof keys === "string") {
        if (data.has(keys)) out[keys] = clone(data.get(keys));
        return out;
      }
      if (Array.isArray(keys)) {
        for (const key of keys) if (data.has(key)) out[key] = clone(data.get(key));
        return out;
      }
      for (const [key, fallback] of Object.entries(keys)) {
        out[key] = data.has(key) ? clone(data.get(key)) : fallback;
      }
      return out;
    },
    set: async (values: Record<string, unknown>) => {
      for (const [key, value] of Object.entries(values)) data.set(key, clone(value));
    },
    remove: async (keys: string | string[]) => {
      for (const key of Array.isArray(keys) ? keys : [keys]) data.delete(key);
    },
  };
  return {
    data,
    mock: {
      storage: {
        local,
        onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
      },
    },
  };
};

let storage: ReturnType<typeof createStorageBrowser>;

beforeEach(() => {
  storage = createStorageBrowser();
  vi.stubGlobal("browser", storage.mock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("normalizeWebUrl", () => {
  it("normalizes trailing slashes, paths, and host casing to an origin", () => {
    expect(normalizeWebUrl("  HTTPS://Pond.Example.COM/some/path///  ")).toBe(
      "https://pond.example.com",
    );
    expect(normalizeWebUrl("http://localhost:3000/")).toBe("http://localhost:3000");
  });

  it("rejects non-http protocols and invalid urls", () => {
    expect(() => normalizeWebUrl("ftp://pond.example.com")).toThrow(
      "The dashboard URL must start with http:// or https://",
    );
    expect(() => normalizeWebUrl("javascript:alert(1)")).toThrow(
      "The dashboard URL must start with http:// or https://",
    );
    expect(() => normalizeWebUrl("not a url")).toThrow();
  });
});

describe("isLocalOrigin", () => {
  it("accepts http(s) origins on localhost, 127.0.0.1, and ipv6 loopback", () => {
    expect(isLocalOrigin("http://localhost:3010")).toBe(true);
    expect(isLocalOrigin("http://localhost:3000/some/path")).toBe(true);
    expect(isLocalOrigin("https://127.0.0.1:8443")).toBe(true);
    expect(isLocalOrigin("http://[::1]:3010")).toBe(true);
  });

  it("rejects remote origins, spoofed subdomains, and non-http values", () => {
    expect(isLocalOrigin("https://pond.example.com")).toBe(false);
    expect(isLocalOrigin("https://localhost.evil.com")).toBe(false);
    expect(isLocalOrigin("ftp://localhost:3000")).toBe(false);
    expect(isLocalOrigin("not a url")).toBe(false);
    expect(isLocalOrigin("javascript:alert(1)")).toBe(false);
  });
});

describe("adoptLocalWebUrl", () => {
  it("adopts a new local port when unlinked and already local", async () => {
    await updateSettings({ webUrl: "http://localhost:3000" });
    await expect(adoptLocalWebUrl("http://localhost:3010/")).resolves.toBe(true);
    expect((await getSettings()).webUrl).toBe("http://localhost:3010");
  });

  it("returns false when the local webUrl is unchanged", async () => {
    await updateSettings({ webUrl: "http://localhost:3010" });
    await expect(adoptLocalWebUrl("http://localhost:3010")).resolves.toBe(false);
  });

  it("does not overwrite a non-local webUrl", async () => {
    await updateSettings({ webUrl: "https://pond.example.com" });
    await expect(adoptLocalWebUrl("http://localhost:3010")).resolves.toBe(false);
    expect((await getSettings()).webUrl).toBe("https://pond.example.com");
  });

  it("does not overwrite when an account is connected", async () => {
    await updateSettings({
      webUrl: "http://localhost:3000",
      account: {
        boardId: "board-1",
        deviceToken: "token",
        deviceId: "device-1",
        label: "Test",
        pondId: "account:board-1",
        connectedAt: 1,
        status: "ok",
      },
    });
    await expect(adoptLocalWebUrl("http://localhost:3010")).resolves.toBe(false);
    expect((await getSettings()).webUrl).toBe("http://localhost:3000");
  });

  it("rejects non-local and invalid origins", async () => {
    await updateSettings({ webUrl: "http://localhost:3000" });
    await expect(adoptLocalWebUrl("https://pond.example.com")).resolves.toBe(false);
    await expect(adoptLocalWebUrl("not a url")).resolves.toBe(false);
    expect((await getSettings()).webUrl).toBe("http://localhost:3000");
  });
});

describe("getSettings", () => {
  it("creates and persists a stable local pond id on first use", async () => {
    const first = await getSettings();
    expect(first.webUrl).toBe(DEFAULT_SETTINGS.webUrl);
    expect(first.localPondId).toMatch(/^local:[0-9a-f-]{36}$/);
    expect(first.syncCode).toBe("");
    expect(first.autoTagRules).toBe("");
    expect(first.account).toBeNull();

    const second = await getSettings();
    expect(second.localPondId).toBe(first.localPondId);
    const stored = storage.data.get("pinboard.settings") as ExtensionSettings;
    expect(stored.localPondId).toBe(first.localPondId);
  });

  it("loads legacy settings that predate the local pond id", async () => {
    await browser.storage.local.set({
      "pinboard.settings": {
        webUrl: "https://pond.example.com",
        syncCode: "pinboard://board-1234.syncsecret-1234567890",
      },
    });
    const settings = await getSettings();
    expect(settings.webUrl).toBe("https://pond.example.com");
    expect(settings.syncCode).toBe("pinboard://board-1234.syncsecret-1234567890");
    expect(settings.localPondId).toMatch(/^local:/);
    expect(settings.autoTagRules).toBe("");
    expect(settings.account).toBeNull();
  });

  it("keeps an existing local pond id unchanged", async () => {
    await browser.storage.local.set({
      "pinboard.settings": { localPondId: "local:kept", webUrl: "https://pond.example.com" },
    });
    const settings = await getSettings();
    expect(settings.localPondId).toBe("local:kept");
    expect(settings.webUrl).toBe("https://pond.example.com");
  });
});

describe("updateSettings and saveSettings", () => {
  it("merges patches and persists the whole settings object", async () => {
    const initial = await getSettings();
    const next = await updateSettings({
      webUrl: "https://pond.example.com",
      syncCode: "pinboard://board-1234.syncsecret-1234567890",
      autoTagRules: 'youtube.com video\ngithub.com "open source"',
    });
    expect(next.localPondId).toBe(initial.localPondId);
    expect(next.webUrl).toBe("https://pond.example.com");
    expect(next.syncCode).toBe("pinboard://board-1234.syncsecret-1234567890");
    expect(next.autoTagRules).toBe('youtube.com video\ngithub.com "open source"');

    const reread = await getSettings();
    expect(reread).toEqual(next);
    expect(reread.autoTagRules).toBe('youtube.com video\ngithub.com "open source"');

    await saveSettings({ ...next, syncCode: "", autoTagRules: "" });
    expect((await getSettings()).syncCode).toBe("");
    expect((await getSettings()).autoTagRules).toBe("");
  });

  it("derives account and legacy pond ids", () => {
    expect(accountPondId("board-1")).toBe("account:board-1");
    expect(legacyPondId("board-1")).toBe("legacy:board-1");
  });
});
