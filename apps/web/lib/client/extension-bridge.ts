import {
  canonicalizeUrl,
  enrichPin,
  isHttpUrl,
  makePin,
  type PondPinStore,
} from "@pinboard/core";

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

  const request = () =>
    window.postMessage(
      { source: PAGE, type: "request-drops", ...(since > 0 ? { since } : {}) },
      window.location.origin,
    );

  const onMessage = (event: MessageEvent) => {
    if (event.source !== window || event.origin !== window.location.origin) return;
    const data = event.data as { source?: string; type?: string; drops?: unknown } | null;
    if (data?.source !== EXTENSION) return;

    if (data.type === "ready" || data.type === "changed") {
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
  return () => window.removeEventListener("message", onMessage);
};
