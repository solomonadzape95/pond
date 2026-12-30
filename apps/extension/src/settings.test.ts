import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  accountPondId,
  DEFAULT_SETTINGS,
  getSettings,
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
