import { afterEach, describe, expect, it, vi } from "vitest";
import {
  forgetPondTab,
  isPondAppUrl,
  openOrFocusPondTab,
  rememberPondTab,
} from "@/src/open-pond";

const ORIGIN = "https://pond.example.com";

type TestTab = {
  id: number;
  windowId: number;
  url?: string;
  active?: boolean;
  lastAccessed?: number;
};

const createHarness = (
  options: {
    tabs?: TestTab[];
    focusedWindowId?: number;
    withSession?: boolean;
  } = {},
) => {
  const tabMap = new Map<number, TestTab>();
  for (const tab of options.tabs ?? []) tabMap.set(tab.id, { ...tab });
  const storageData = new Map<string, unknown>();
  let nextTabId = 1000;
  const created: Array<{ url?: string; active?: boolean }> = [];
  const updated: Array<{ tabId: number; patch: Record<string, unknown> }> = [];
  const focusedWindows: number[] = [];

  const session = {
    get: vi.fn(async (key: string | string[]) => {
      const keys = Array.isArray(key) ? key : [key];
      const out: Record<string, unknown> = {};
      for (const item of keys) {
        if (storageData.has(item)) out[item] = structuredClone(storageData.get(item));
      }
      return out;
    }),
    set: vi.fn(async (values: Record<string, unknown>) => {
      for (const [key, value] of Object.entries(values)) {
        storageData.set(key, structuredClone(value));
      }
    }),
  };

  const tabs = {
    query: vi.fn(async (query: { url?: string }) => {
      const prefix = query?.url?.replace(/\*$/, "") ?? "";
      return [...tabMap.values()]
        .filter((tab) => typeof tab.url === "string" && tab.url.startsWith(prefix))
        .map((tab) => ({ ...tab }));
    }),
    get: vi.fn(async (tabId: number) => {
      const tab = tabMap.get(tabId);
      if (!tab) throw new Error(`No tab with id: ${tabId}`);
      return { ...tab };
    }),
    update: vi.fn(async (tabId: number, patch: Record<string, unknown>) => {
      const tab = tabMap.get(tabId);
      if (!tab) throw new Error(`No tab with id: ${tabId}`);
      updated.push({ tabId, patch: { ...patch } });
      if (patch.active === true) {
        for (const [id, other] of tabMap) {
          if (id !== tabId && other.windowId === tab.windowId) other.active = false;
        }
      }
      if (typeof patch.url === "string") tab.url = patch.url;
      if (typeof patch.active === "boolean") tab.active = patch.active;
      return { ...tab };
    }),
    create: vi.fn(async (props: { url?: string; active?: boolean }) => {
      const id = nextTabId++;
      const tab: TestTab = {
        id,
        windowId: options.focusedWindowId ?? 1,
        url: props.url,
        active: props.active ?? true,
        lastAccessed: Date.now(),
      };
      tabMap.set(id, tab);
      created.push({ ...props });
      return { ...tab };
    }),
  };

  const windows = {
    getLastFocused: vi.fn(async () => {
      if (options.focusedWindowId === undefined) throw new Error("No focused window");
      return { id: options.focusedWindowId };
    }),
    update: vi.fn(async (windowId: number, info: { focused?: boolean }) => {
      if (info.focused) focusedWindows.push(windowId);
      return { id: windowId };
    }),
  };

  const browserMock = {
    tabs,
    windows,
    storage: options.withSession === false ? {} : { session },
  };

  return { browserMock, tabMap, storageData, session, created, updated, focusedWindows };
};

const cleanupIds: number[] = [];

const useHarness = (options: Parameters<typeof createHarness>[0] = {}) => {
  const harness = createHarness(options);
  vi.stubGlobal("browser", harness.browserMock);
  return harness;
};

const trackRemember = (tabId: number, origin?: string) => {
  cleanupIds.push(tabId);
  return rememberPondTab(tabId, origin);
};

const storedIds = (harness: ReturnType<typeof createHarness>): number[] => {
  const ids: number[] = [];
  for (const value of harness.storageData.values()) {
    if (!Array.isArray(value)) continue;
    for (const item of value) {
      if (typeof item === "number") ids.push(item);
      else if (
        item &&
        typeof item === "object" &&
        typeof (item as { tabId?: unknown }).tabId === "number"
      ) {
        ids.push((item as { tabId: number }).tabId);
      }
    }
  }
  return ids;
};

afterEach(async () => {
  for (const tabId of cleanupIds.splice(0)) await forgetPondTab(tabId);
  vi.unstubAllGlobals();
});

describe("isPondAppUrl", () => {
  it("accepts the app root and welcome page on the target origin", () => {
    expect(isPondAppUrl(`${ORIGIN}/`, ORIGIN)).toBe(true);
    expect(isPondAppUrl(ORIGIN, ORIGIN)).toBe(true);
    expect(isPondAppUrl(`${ORIGIN}/?q=tea#top`, ORIGIN)).toBe(true);
    expect(isPondAppUrl(`${ORIGIN}/welcome`, ORIGIN)).toBe(true);
    expect(isPondAppUrl(`${ORIGIN}/welcome/`, ORIGIN)).toBe(true);
  });

  it("rejects non-app pages on the same origin", () => {
    expect(isPondAppUrl(`${ORIGIN}/docs`, ORIGIN)).toBe(false);
    expect(isPondAppUrl(`${ORIGIN}/docs/getting-started`, ORIGIN)).toBe(false);
    expect(isPondAppUrl(`${ORIGIN}/privacy`, ORIGIN)).toBe(false);
    expect(isPondAppUrl(`${ORIGIN}/c/board-1`, ORIGIN)).toBe(false);
    expect(isPondAppUrl(`${ORIGIN}/reset-password`, ORIGIN)).toBe(false);
    expect(isPondAppUrl(`${ORIGIN}/admin`, ORIGIN)).toBe(false);
  });

  it("rejects other origins and malformed urls", () => {
    expect(isPondAppUrl("https://other.example.com/", ORIGIN)).toBe(false);
    expect(isPondAppUrl("not a url", ORIGIN)).toBe(false);
  });
});

describe("openOrFocusPondTab", () => {
  it("reuses and focuses an existing Pond tab without creating a new tab", async () => {
    const harness = useHarness({
      tabs: [{ id: 7, windowId: 3, url: `${ORIGIN}/`, active: false, lastAccessed: 10 }],
      focusedWindowId: 3,
    });

    const result = await openOrFocusPondTab(ORIGIN);

    expect(result).toEqual({ reused: true, tabId: 7 });
    expect(harness.browserMock.tabs.query).toHaveBeenCalledWith({ url: `${ORIGIN}/*` });
    expect(harness.created).toEqual([]);
    expect(harness.updated).toEqual([{ tabId: 7, patch: { active: true } }]);
    expect(harness.focusedWindows).toEqual([3]);
  });

  it("ignores docs, privacy, and board pages on the same origin", async () => {
    const harness = useHarness({
      tabs: [
        { id: 1, windowId: 1, url: `${ORIGIN}/docs` },
        { id: 2, windowId: 1, url: `${ORIGIN}/docs/intro` },
        { id: 3, windowId: 1, url: `${ORIGIN}/privacy` },
        { id: 4, windowId: 1, url: `${ORIGIN}/c/abc123` },
        { id: 5, windowId: 1, url: `${ORIGIN}/reset-password` },
        { id: 6, windowId: 1, url: `${ORIGIN}/admin` },
      ],
      focusedWindowId: 1,
    });

    const result = await openOrFocusPondTab(ORIGIN);

    expect(result).toEqual({ reused: false, tabId: 1000 });
    expect(harness.updated).toEqual([]);
    expect(harness.created).toEqual([{ url: `${ORIGIN}/`, active: true }]);
  });

  it("falls back to tracked tab ids when tabs.query returns nothing and prunes closed tabs", async () => {
    const harness = useHarness({
      tabs: [{ id: 21, windowId: 2, url: `${ORIGIN}/`, active: false, lastAccessed: 4 }],
      focusedWindowId: 2,
    });
    harness.browserMock.tabs.query.mockResolvedValue([]);
    await trackRemember(21, ORIGIN);
    await trackRemember(999, ORIGIN);

    const result = await openOrFocusPondTab(ORIGIN);

    expect(result).toEqual({ reused: true, tabId: 21 });
    expect(harness.created).toEqual([]);
    expect(harness.updated).toEqual([{ tabId: 21, patch: { active: true } }]);
    expect(harness.focusedWindows).toEqual([2]);
    expect(storedIds(harness)).toEqual([21]);
  });

  it("accepts a tracked tab whose url is hidden", async () => {
    const harness = useHarness({
      tabs: [{ id: 33, windowId: 1 }],
      focusedWindowId: 1,
    });
    harness.browserMock.tabs.query.mockResolvedValue([]);
    await trackRemember(33, ORIGIN);

    const result = await openOrFocusPondTab(ORIGIN);

    expect(result).toEqual({ reused: true, tabId: 33 });
    expect(harness.updated).toEqual([{ tabId: 33, patch: { active: true } }]);
  });

  it("uses the in-memory fallback when storage.session is unavailable", async () => {
    const harness = useHarness({
      tabs: [{ id: 51, windowId: 1, url: `${ORIGIN}/`, active: false }],
      focusedWindowId: 1,
      withSession: false,
    });
    harness.browserMock.tabs.query.mockResolvedValue([]);
    await trackRemember(51, ORIGIN);

    expect(await openOrFocusPondTab(ORIGIN)).toEqual({ reused: true, tabId: 51 });

    await forgetPondTab(51);
    expect(await openOrFocusPondTab(ORIGIN)).toEqual({ reused: false, tabId: 1000 });
    expect(harness.created).toEqual([{ url: `${ORIGIN}/`, active: true }]);
  });

  it("prefers the current window's Pond tab over another window's Pond tab", async () => {
    const harness = useHarness({
      tabs: [
        {
          id: 10,
          windowId: 2,
          url: `${ORIGIN}/`,
          active: true,
          lastAccessed: 9999,
        },
        {
          id: 11,
          windowId: 1,
          url: `${ORIGIN}/welcome`,
          active: false,
          lastAccessed: 1,
        },
      ],
      focusedWindowId: 1,
    });

    const result = await openOrFocusPondTab(ORIGIN);

    expect(result).toEqual({ reused: true, tabId: 11 });
    expect(harness.updated).toEqual([{ tabId: 11, patch: { active: true } }]);
    expect(harness.focusedWindows).toEqual([1]);
  });

  it("prefers an active tab, then the most recently accessed tab", async () => {
    const activeHarness = useHarness({
      tabs: [
        { id: 61, windowId: 1, url: `${ORIGIN}/`, active: false, lastAccessed: 100 },
        { id: 62, windowId: 1, url: `${ORIGIN}/`, active: true, lastAccessed: 1 },
        { id: 63, windowId: 1, url: `${ORIGIN}/welcome`, active: false, lastAccessed: 200 },
      ],
      focusedWindowId: 1,
    });
    expect(await openOrFocusPondTab(ORIGIN)).toEqual({ reused: true, tabId: 62 });

    const recentHarness = useHarness({
      tabs: [
        { id: 71, windowId: 1, url: `${ORIGIN}/`, active: false, lastAccessed: 10 },
        { id: 72, windowId: 1, url: `${ORIGIN}/`, active: false, lastAccessed: 50 },
        { id: 73, windowId: 1, url: `${ORIGIN}/`, active: false, lastAccessed: 30 },
      ],
      focusedWindowId: 1,
    });
    expect(await openOrFocusPondTab(ORIGIN)).toEqual({ reused: true, tabId: 72 });

    const tieHarness = useHarness({
      tabs: [
        { id: 81, windowId: 1, url: `${ORIGIN}/`, active: false },
        { id: 82, windowId: 1, url: `${ORIGIN}/`, active: false },
      ],
      focusedWindowId: 1,
    });
    expect(await openOrFocusPondTab(ORIGIN)).toEqual({ reused: true, tabId: 82 });

    expect(activeHarness.created).toEqual([]);
    expect(recentHarness.created).toEqual([]);
    expect(tieHarness.created).toEqual([]);
  });

  it("navigates to #profile when hash is passed", async () => {
    const harness = useHarness({
      tabs: [{ id: 40, windowId: 1, url: `${ORIGIN}/`, active: true }],
      focusedWindowId: 1,
    });

    const result = await openOrFocusPondTab(ORIGIN, "#profile");

    expect(result).toEqual({ reused: true, tabId: 40 });
    expect(harness.updated).toEqual([
      { tabId: 40, patch: { active: true, url: `${ORIGIN}/#profile` } },
    ]);
  });

  it("normalizes a hash without a leading #", async () => {
    const harness = useHarness({
      tabs: [{ id: 41, windowId: 1, url: `${ORIGIN}/`, active: true }],
      focusedWindowId: 1,
    });

    await openOrFocusPondTab(ORIGIN, "profile");

    expect(harness.updated).toEqual([
      { tabId: 41, patch: { active: true, url: `${ORIGIN}/#profile` } },
    ]);
  });

  it("does not mutate the tab url when hash is omitted", async () => {
    const harness = useHarness({
      tabs: [{ id: 42, windowId: 1, url: `${ORIGIN}/welcome`, active: false }],
      focusedWindowId: 1,
    });

    const result = await openOrFocusPondTab(ORIGIN);

    expect(result).toEqual({ reused: true, tabId: 42 });
    expect(harness.updated).toEqual([{ tabId: 42, patch: { active: true } }]);
    expect(harness.updated[0]?.patch).not.toHaveProperty("url");
  });

  it("creates a new tab when no Pond tab is open", async () => {
    const harness = useHarness({
      tabs: [{ id: 1, windowId: 1, url: "https://other.example.com/" }],
      focusedWindowId: 1,
    });

    const result = await openOrFocusPondTab(ORIGIN);

    expect(result).toEqual({ reused: false, tabId: 1000 });
    expect(harness.updated).toEqual([]);
    expect(harness.created).toEqual([{ url: `${ORIGIN}/`, active: true }]);
  });

  it("creates a new tab at the requested hash when no Pond tab is open", async () => {
    const harness = useHarness({ tabs: [], focusedWindowId: 1 });

    const result = await openOrFocusPondTab(ORIGIN, "#profile");

    expect(result).toEqual({ reused: false, tabId: 1000 });
    expect(harness.created).toEqual([{ url: `${ORIGIN}/#profile`, active: true }]);
  });
});
