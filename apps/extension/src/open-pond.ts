/**
 * Finds and focuses an existing Pond tab, or opens a new one. Chrome without
 * the "tabs" permission hides tab URLs from tabs.query, so tabs that speak the
 * bridge handshake are also remembered by ID (persisted in storage.session
 * across MV3 service worker restarts).
 */

const POND_TABS_KEY = "pinboard.pondTabs";

type RememberedPondTab = {
  tabId: number;
  origin?: string;
};

type SessionStorageArea = {
  get: (keys: string | string[]) => Promise<Record<string, unknown>>;
  set: (values: Record<string, unknown>) => Promise<void>;
};

type TabLike = {
  id?: number;
  windowId?: number;
  url?: string;
  active?: boolean;
  lastAccessed?: number;
};

export type OpenPondResult = {
  reused: boolean;
  tabId?: number;
};

/** Used when browser.storage.session is unavailable (Firefox, tests). */
const memoryTabs = new Set<number>();
let writeQueue: Promise<void> = Promise.resolve();

const enqueue = <T>(task: () => Promise<T>): Promise<T> => {
  const run = writeQueue.then(task, task);
  writeQueue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
};

const sessionArea = (): SessionStorageArea | null => {
  if (typeof browser === "undefined") return null;
  try {
    const area = (browser.storage as unknown as { session?: SessionStorageArea }).session;
    if (area && typeof area.get === "function" && typeof area.set === "function") {
      return area;
    }
  } catch {
    // Some browsers throw when storage.session is accessed.
  }
  return null;
};

const parseRemembered = (raw: unknown): RememberedPondTab[] => {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<number>();
  const list: RememberedPondTab[] = [];
  for (const item of raw) {
    let tabId: number | undefined;
    let origin: string | undefined;
    if (typeof item === "number" && Number.isFinite(item)) {
      tabId = item;
    } else if (item && typeof item === "object") {
      const record = item as { tabId?: unknown; id?: unknown; origin?: unknown };
      const candidate = typeof record.tabId === "number" ? record.tabId : record.id;
      if (typeof candidate === "number" && Number.isFinite(candidate)) tabId = candidate;
      if (typeof record.origin === "string" && record.origin) origin = record.origin;
    }
    if (tabId === undefined || seen.has(tabId)) continue;
    seen.add(tabId);
    list.push(origin ? { tabId, origin } : { tabId });
  }
  return list;
};

const readRemembered = async (): Promise<RememberedPondTab[]> => {
  const area = sessionArea();
  if (!area) {
    return [...memoryTabs].map((tabId) => ({ tabId }));
  }
  try {
    const stored = await area.get(POND_TABS_KEY);
    return parseRemembered(stored?.[POND_TABS_KEY]);
  } catch {
    return [...memoryTabs].map((tabId) => ({ tabId }));
  }
};

const writeRemembered = async (tabs: RememberedPondTab[]): Promise<void> => {
  const area = sessionArea();
  if (!area) {
    memoryTabs.clear();
    for (const tab of tabs) memoryTabs.add(tab.tabId);
    return;
  }
  try {
    await area.set({ [POND_TABS_KEY]: tabs });
  } catch {
    memoryTabs.clear();
    for (const tab of tabs) memoryTabs.add(tab.tabId);
  }
};

export const rememberPondTab = (tabId: number, origin?: string): Promise<void> => {
  if (!Number.isFinite(tabId)) return Promise.resolve();
  return enqueue(async () => {
    const tabs = await readRemembered();
    const next = tabs.filter((tab) => tab.tabId !== tabId);
    const cleanOrigin = typeof origin === "string" && origin.trim() ? origin.trim() : undefined;
    next.push(cleanOrigin ? { tabId, origin: cleanOrigin } : { tabId });
    await writeRemembered(next);
  });
};

const removeRemembered = (tabIds: number[]): Promise<void> =>
  enqueue(async () => {
    if (!tabIds.length) return;
    const ids = new Set(tabIds);
    const tabs = await readRemembered();
    const next = tabs.filter((tab) => !ids.has(tab.tabId));
    if (next.length !== tabs.length) await writeRemembered(next);
    for (const id of tabIds) memoryTabs.delete(id);
  });

export const forgetPondTab = (tabId: number): Promise<void> => removeRemembered([tabId]);

/** True only for the Pond app itself, not docs or other pages on the origin. */
export const isPondAppUrl = (url: string, targetOrigin: string): boolean => {
  try {
    const parsed = new URL(url);
    if (parsed.origin !== targetOrigin) return false;
    const path = parsed.pathname.replace(/\/+$/, "") || "/";
    return path === "/" || path === "/welcome";
  } catch {
    return false;
  }
};

const tabScore = (tab: TabLike, focusedWindowId: number | undefined) => ({
  focused: focusedWindowId !== undefined && tab.windowId === focusedWindowId ? 1 : 0,
  active: tab.active ? 1 : 0,
  accessed:
    typeof tab.lastAccessed === "number" && Number.isFinite(tab.lastAccessed)
      ? tab.lastAccessed
      : Number.NEGATIVE_INFINITY,
});

const isBetterCandidate = (
  next: ReturnType<typeof tabScore>,
  nextIndex: number,
  best: ReturnType<typeof tabScore>,
  bestIndex: number,
): boolean => {
  if (next.focused !== best.focused) return next.focused > best.focused;
  if (next.active !== best.active) return next.active > best.active;
  if (next.accessed !== best.accessed) return next.accessed > best.accessed;
  // Prefer the most recently listed tab when all else ties.
  return nextIndex > bestIndex;
};

export const openOrFocusPondTab = async (
  webUrl: string,
  hash?: string,
): Promise<OpenPondResult> => {
  const targetOrigin = new URL(webUrl).origin;
  const rawHash = typeof hash === "string" ? hash.trim() : "";
  const hasHash = rawHash.length > 0;
  const normalizedHash = hasHash
    ? rawHash.startsWith("#")
      ? rawHash
      : `#${rawHash}`
    : "";
  const targetUrl = hasHash ? `${targetOrigin}/${normalizedHash}` : `${targetOrigin}/`;

  const candidates = new Map<number, TabLike>();

  try {
    const queried = await browser.tabs.query({ url: `${targetOrigin}/*` });
    for (const tab of queried ?? []) {
      if (tab?.id != null) candidates.set(tab.id, tab as TabLike);
    }
  } catch {
    // Querying by URL may be unavailable without tabs/host permission.
  }

  const tracked = await readRemembered();
  const missing: number[] = [];
  for (const entry of tracked) {
    if (entry.origin && entry.origin !== targetOrigin) continue;
    try {
      const tab = await browser.tabs.get(entry.tabId);
      if (tab?.id != null) {
        if (!candidates.has(tab.id)) candidates.set(tab.id, tab as TabLike);
      } else {
        missing.push(entry.tabId);
      }
    } catch {
      missing.push(entry.tabId);
    }
  }
  if (missing.length) await removeRemembered(missing);

  const matching = [...candidates.values()].filter((tab): tab is TabLike & { id: number } => {
    if (tab.id == null) return false;
    if (!tab.url) return true;
    return isPondAppUrl(tab.url, targetOrigin);
  });

  let focusedWindowId: number | undefined;
  try {
    const focused = await browser.windows.getLastFocused();
    if (typeof focused?.id === "number") focusedWindowId = focused.id;
  } catch {
    // Fall back to tab state if the focused window cannot be read.
  }

  let best: (TabLike & { id: number }) | undefined;
  let bestScore = { focused: 0, active: 0, accessed: Number.NEGATIVE_INFINITY };
  let bestIndex = -1;
  matching.forEach((tab, index) => {
    const score = tabScore(tab, focusedWindowId);
    if (!best || isBetterCandidate(score, index, bestScore, bestIndex)) {
      best = tab;
      bestScore = score;
      bestIndex = index;
    }
  });

  if (best) {
    const tabId = best.id;
    try {
      if (hasHash) {
        await browser.tabs.update(tabId, { active: true, url: targetUrl });
      } else {
        await browser.tabs.update(tabId, { active: true });
      }
      if (typeof best.windowId === "number") {
        try {
          await browser.windows.update(best.windowId, { focused: true });
        } catch {
          // The window may have closed; the tab is still active.
        }
      }
      return { reused: true, tabId };
    } catch {
      // The tab disappeared between listing and updating; open a fresh one.
    }
  }

  const created = await browser.tabs.create({ url: targetUrl, active: true });
  return { reused: false, tabId: created?.id };
};
