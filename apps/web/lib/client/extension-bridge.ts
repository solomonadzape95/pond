import {
  canonicalizeUrl,
  enrichPin,
  isHttpUrl,
  makePin,
  type LocalPin,
  type PondPinStore,
} from "@pinboard/core";

export type PairExtensionResult = {
  ok: boolean;
  label?: string;
  error?: string;
};

const newRequestId = (): string => {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `pair-${Date.now()}-${Math.random().toString(36).slice(2)}`;
};

/**
 * Pairs the extension installed in this browser with the unlocked pond.
 * The page hands the extension a one-time connect code and the in-memory DEK
 * directly over the same-origin bridge, so the user never copies anything.
 */
export const pairInstalledExtension = (
  payload: { code: string; dek: string; webUrl: string },
  timeoutMs = 10_000,
): Promise<PairExtensionResult> =>
  new Promise((resolve) => {
    const requestId = newRequestId();
    let settled = false;

    const finish = (result: PairExtensionResult) => {
      if (settled) return;
      settled = true;
      window.removeEventListener("message", onMessage);
      clearTimeout(timer);
      resolve(result);
    };

    const onMessage = (event: MessageEvent) => {
      if (event.source !== window || event.origin !== window.location.origin) return;
      const data = event.data as
        | {
            source?: unknown;
            type?: unknown;
            requestId?: unknown;
            ok?: unknown;
            label?: unknown;
            error?: unknown;
          }
        | null;
      if (
        !data ||
        data.source !== EXTENSION ||
        data.type !== "pair-result" ||
        data.requestId !== requestId
      ) {
        return;
      }
      const label =
        typeof data.label === "string" && data.label.trim() ? data.label.trim() : undefined;
      if (data.ok === true) {
        finish({ ok: true, ...(label ? { label } : {}) });
        return;
      }
      const error =
        typeof data.error === "string" && data.error.trim()
          ? data.error.trim()
          : "The extension could not pair. Try again.";
      finish({ ok: false, error });
    };

    const timer = setTimeout(
      () =>
        finish({
          ok: false,
          error: "The extension did not respond. Reload the extension and try again.",
        }),
      timeoutMs,
    );
    window.addEventListener("message", onMessage);
    window.postMessage(
      {
        source: PAGE,
        type: "pair-extension",
        requestId,
        code: payload.code,
        dek: payload.dek,
        webUrl: payload.webUrl,
      },
      window.location.origin,
    );
  });

/**
 * Receives device-only drops from the pond extension in this browser, through
 * its content script on this page. Drops are untrusted input: each one is
 * rebuilt with makePin, and URLs already in the pond (including deleted ones)
 * are left alone, so deleting a drop here keeps it deleted.
 */
const PAGE = "pond-web";
const EXTENSION = "pond-extension";
const MAX_DROPS = 5000;

type RawDrop = Record<string, unknown>;

const text = (value: unknown, max: number): string =>
  typeof value === "string" ? value.slice(0, max) : "";

const time = (value: unknown, fallback: number): number =>
  typeof value === "number" && Number.isFinite(value) && value > 0 ? value : fallback;

const tagsOf = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((tag): tag is string => typeof tag === "string" && tag.length > 0 && tag.length <= 60).slice(0, 30)
    : [];

type DropCandidate = {
  drop: RawDrop;
  url: string;
  urlCanonical: string;
  createdAt: number;
  updatedAt: number;
};

const parseDrops = (raw: unknown): DropCandidate[] => {
  if (!Array.isArray(raw)) return [];
  const now = Date.now();
  const seen = new Set<string>();
  const candidates: DropCandidate[] = [];
  for (const item of raw.slice(0, MAX_DROPS)) {
    if (typeof item !== "object" || item === null) continue;
    const drop = item as RawDrop;
    const url = text(drop.url, 2000);
    if (!isHttpUrl(url)) continue;
    const urlCanonical = canonicalizeUrl(url);
    if (seen.has(urlCanonical)) continue;
    seen.add(urlCanonical);
    candidates.push({
      drop,
      url,
      urlCanonical,
      createdAt: Math.min(time(drop.createdAt, now), now),
      updatedAt: Math.min(time(drop.updatedAt, now), now),
    });
  }
  return candidates;
};

const importCandidates = async (
  store: PondPinStore,
  idScope: string,
  candidates: DropCandidate[],
): Promise<number> => {
  if (!candidates.length) return 0;
  const existing = await store.db.pins.where("pondId").equals(store.pondId).toArray();
  // Deleted pins are intentionally included so removing a drop here sticks.
  const known = new Set(existing.map((pin) => pin.urlCanonical));
  const accepted = candidates.filter((candidate) => !known.has(candidate.urlCanonical));
  if (!accepted.length) return 0;

  const fresh = await Promise.all(
    accepted.map(async ({ drop, url, createdAt, updatedAt }) => {
      const pin = await makePin(
        {
          url,
          title: text(drop.title, 300),
          description: text(drop.description, 2000),
          image: text(drop.image, 2000),
          favicon: text(drop.favicon, 2000),
          note: text(drop.note, 1000),
          selection: text(drop.selection, 4000),
        },
        idScope,
      );
      return enrichPin({
        ...pin,
        tags: tagsOf(drop.tags),
        ...(drop.unread === true ? { unread: true } : {}),
        createdAt,
        updatedAt,
      });
    }),
  );
  await store.bulkPut(fresh);
  return fresh.length;
};

export const importDrops = async (
  store: PondPinStore,
  idScope: string,
  raw: unknown,
): Promise<number> => importCandidates(store, idScope, parseDrops(raw));

const bridgeDropOf = (pin: LocalPin) => ({
  id: pin.id,
  url: pin.url,
  title: pin.title,
  description: pin.description,
  image: pin.image,
  favicon: pin.favicon,
  note: pin.note,
  selection: pin.selection,
  ...(pin.unread ? { unread: true } : {}),
  tags: pin.tags,
  createdAt: pin.createdAt,
  updatedAt: pin.updatedAt,
});

/**
 * Connects to the extension if it is installed. Returns a cleanup function.
 * `onImported` reports how many new drops arrived.
 */
export const connectExtensionBridge = (
  store: PondPinStore,
  idScope: string,
  onImported: (count: number) => void,
): (() => void) => {
  let busy = false;
  let again = false;
  let since = 0;
  let connected = true;
  let pushedOnReady = false;
  let importedOnce = false;

  const request = () =>
    window.postMessage(
      { source: PAGE, type: "request-drops", ...(since > 0 ? { since } : {}) },
      window.location.origin,
    );

  // Web -> extension recovery: if the extension lost its local store (for
  // example after a reload), the open pond tab restores the web side's drops.
  const pushDrops = async () => {
    let pins: LocalPin[];
    try {
      pins = await store.all();
    } catch {
      return;
    }
    if (!connected) return;
    const drops = pins
      .filter((pin) => !pin.deleted)
      .slice(0, MAX_DROPS)
      .map(bridgeDropOf);
    if (!drops.length) return;
    window.postMessage({ source: PAGE, type: "push-drops", drops }, window.location.origin);
  };

  const onMessage = (event: MessageEvent) => {
    if (event.source !== window || event.origin !== window.location.origin) return;
    const data = event.data as { source?: string; type?: string; drops?: unknown } | null;
    if (data?.source !== EXTENSION) return;

    if (data.type === "ready") {
      request();
      if (!pushedOnReady) {
        pushedOnReady = true;
        void pushDrops();
      }
      return;
    }
    if (data.type === "changed") {
      request();
      return;
    }
    if (data.type !== "drops") return;
    if (busy) {
      again = true;
      return;
    }
    const candidates = parseDrops(data.drops);
    const latest = candidates.reduce(
      (max, candidate) => Math.max(max, candidate.updatedAt),
      0,
    );
    busy = true;
    void importCandidates(store, idScope, candidates)
      .then((count) => {
        if (latest > since) since = latest;
        if (!importedOnce) {
          importedOnce = true;
          void pushDrops();
        }
        if (count) onImported(count);
      })
      .catch(() => undefined)
      .finally(() => {
        busy = false;
        if (again) {
          again = false;
          request();
        }
      });
  };

  window.addEventListener("message", onMessage);
  window.postMessage({ source: PAGE, type: "hello" }, window.location.origin);
  return () => {
    connected = false;
    window.removeEventListener("message", onMessage);
  };
};
