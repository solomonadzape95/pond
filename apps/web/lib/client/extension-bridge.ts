import {
  canonicalizeUrl,
  enrichPin,
  isHttpUrl,
  makePin,
  type LocalPin,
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

const importDrops = async (store: PondPinStore, idScope: string, raw: unknown): Promise<number> => {
  if (!Array.isArray(raw)) return 0;
  const fresh: LocalPin[] = [];
  const seen = new Set<string>();
  for (const item of raw.slice(0, MAX_DROPS)) {
    if (typeof item !== "object" || item === null) continue;
    const drop = item as RawDrop;
    const url = text(drop.url, 2000);
    if (!isHttpUrl(url)) continue;
    const urlCanonical = canonicalizeUrl(url);
    if (seen.has(urlCanonical)) continue;
    seen.add(urlCanonical);

    const known = await store.db.pins
      .where("[pondId+urlCanonical]")
      .equals([store.pondId, urlCanonical])
      .count();
    if (known) continue;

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
    const now = Date.now();
    fresh.push(
      enrichPin({
        ...pin,
        tags: tagsOf(drop.tags),
        createdAt: Math.min(time(drop.createdAt, now), now),
        updatedAt: Math.min(time(drop.updatedAt, now), now),
      }),
    );
  }
  if (fresh.length) await store.bulkPut(fresh);
  return fresh.length;
};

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

  const request = () => window.postMessage({ source: PAGE, type: "request-drops" }, window.location.origin);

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
    busy = true;
    void importDrops(store, idScope, data.drops)
      .then((count) => {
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
