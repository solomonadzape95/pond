"use client";

import { useSyncExternalStore } from "react";
import type { Pin } from "@pinboard/core";

export const SHARED_COLLECTIONS_STORAGE_KEY = "pond.sharedCollections.v1";
const SHARED_COLLECTIONS_EVENT = "pond:shared-collections";

export const MAX_SHARED_COLLECTION_ITEMS = 500;
const MAX_ITEM_TITLE_LENGTH = 200;
const MAX_ITEM_DESCRIPTION_LENGTH = 300;
const MAX_ITEM_NOTE_LENGTH = 600;
const MAX_ITEM_TAGS = 12;

export type SharedCollectionItemInput = {
  url: string;
  title: string;
  domain: string;
  description?: string;
  tags: string[];
  note?: string;
  favicon?: string;
};

export type SharedCollectionDraft = {
  title: string;
  description?: string;
  tags?: string[];
  items: SharedCollectionItemInput[];
};

export type SharedCollectionSummary = {
  id: string;
  title: string;
  description: string;
  tags: string[];
  items: SharedCollectionItemInput[];
  itemCount: number;
  createdAt: number;
  updatedAt: number;
};

export type SharedCollectionRecord = {
  id: string;
  manageToken: string;
  sharePath: string;
  title: string;
  itemCount: number;
  includeNotes: boolean;
  updatedAt: number;
};

export type SharedCollectionsMap = Record<string, SharedCollectionRecord>;

export type PublishCollectionInput = SharedCollectionDraft & {
  bundleId: string;
  includeNotes: boolean;
};

export type UpdateSharedCollectionInput = SharedCollectionDraft & {
  id: string;
  manageToken: string;
  bundleId?: string;
  includeNotes: boolean;
};

const EMPTY_MAP: SharedCollectionsMap = Object.freeze({});
let cachedRaw: string | null | undefined;
let cachedMap: SharedCollectionsMap = EMPTY_MAP;

const parseRecord = (value: unknown): SharedCollectionRecord | null => {
  if (typeof value !== "object" || value === null) return null;
  const record = value as Record<string, unknown>;
  if (
    typeof record.id !== "string" ||
    !record.id ||
    typeof record.manageToken !== "string" ||
    !record.manageToken ||
    typeof record.sharePath !== "string" ||
    !record.sharePath ||
    typeof record.title !== "string" ||
    typeof record.itemCount !== "number" ||
    !Number.isFinite(record.itemCount) ||
    typeof record.updatedAt !== "number" ||
    !Number.isFinite(record.updatedAt)
  ) {
    return null;
  }
  return {
    id: record.id,
    manageToken: record.manageToken,
    sharePath: record.sharePath,
    title: record.title,
    itemCount: Math.max(0, Math.trunc(record.itemCount)),
    includeNotes: record.includeNotes === true,
    updatedAt: record.updatedAt,
  };
};

const parseMap = (raw: string | null): SharedCollectionsMap => {
  if (!raw) return EMPTY_MAP;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return EMPTY_MAP;
    const next: SharedCollectionsMap = {};
    for (const [bundleId, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (!bundleId) continue;
      const record = parseRecord(value);
      if (record) next[bundleId] = record;
    }
    return Object.keys(next).length ? next : EMPTY_MAP;
  } catch {
    return EMPTY_MAP;
  }
};

const readMap = (): SharedCollectionsMap => {
  if (typeof window === "undefined") return EMPTY_MAP;
  try {
    const raw = window.localStorage.getItem(SHARED_COLLECTIONS_STORAGE_KEY);
    if (cachedRaw === raw) return cachedMap;
    cachedRaw = raw;
    cachedMap = parseMap(raw);
    return cachedMap;
  } catch {
    return EMPTY_MAP;
  }
};

const writeMap = (next: SharedCollectionsMap): void => {
  if (typeof window === "undefined") return;
  const raw = JSON.stringify(next);
  try {
    window.localStorage.setItem(SHARED_COLLECTIONS_STORAGE_KEY, raw);
    cachedRaw = raw;
    cachedMap = Object.keys(next).length ? next : EMPTY_MAP;
  } catch {
    cachedRaw = undefined;
    cachedMap = EMPTY_MAP;
  }
  window.dispatchEvent(new Event(SHARED_COLLECTIONS_EVENT));
};

const subscribe = (onChange: () => void) => {
  if (typeof window === "undefined") return () => {};
  const onStorage = (event: StorageEvent) => {
    if (event.key !== SHARED_COLLECTIONS_STORAGE_KEY && event.key !== null) return;
    cachedRaw = undefined;
    onChange();
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(SHARED_COLLECTIONS_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(SHARED_COLLECTIONS_EVENT, onChange);
  };
};

export const getSharedCollections = (): SharedCollectionsMap => readMap();

export const useSharedCollections = (): SharedCollectionsMap =>
  useSyncExternalStore(subscribe, readMap, () => EMPTY_MAP);

export const getSharedCollectionRecord = (bundleId: string): SharedCollectionRecord | null =>
  readMap()[bundleId] ?? null;

const findRecordEntry = (
  key: string,
): { bundleId: string; record: SharedCollectionRecord } | null => {
  const map = readMap();
  if (map[key]) return { bundleId: key, record: map[key] };
  for (const [bundleId, record] of Object.entries(map)) {
    if (record.id === key) return { bundleId, record };
  }
  return null;
};

const isHttpUrl = (value: string): boolean => {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
};

const hostnameFromUrl = (value: string): string => {
  try {
    return new URL(value).hostname;
  } catch {
    return "";
  }
};

const normalizeTags = (tags: readonly string[] | undefined): string[] => {
  const next: string[] = [];
  const seen = new Set<string>();
  for (const raw of tags ?? []) {
    if (typeof raw !== "string") continue;
    const tag = raw
      .trim()
      .toLowerCase()
      .replace(/^#+/, "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 48);
    if (!tag || seen.has(tag)) continue;
    seen.add(tag);
    next.push(tag);
    if (next.length >= MAX_ITEM_TAGS) break;
  }
  return next;
};

export const toSharedCollectionItem = (
  pin: Pin,
  includeNotes: boolean,
): SharedCollectionItemInput | null => {
  const url = pin.url?.trim();
  if (!url || !isHttpUrl(url)) return null;

  const domain = (pin.domain?.trim().toLowerCase() || hostnameFromUrl(url)).slice(0, 255);
  const title = (pin.title?.trim() || domain || url).slice(0, MAX_ITEM_TITLE_LENGTH);
  const item: SharedCollectionItemInput = {
    url,
    title,
    domain,
    tags: normalizeTags(pin.tags),
  };

  const description = (pin.description?.trim() || pin.summary?.trim() || "").slice(
    0,
    MAX_ITEM_DESCRIPTION_LENGTH,
  );
  if (description) item.description = description;

  if (includeNotes) {
    const note = (pin.note ?? "").trim().slice(0, MAX_ITEM_NOTE_LENGTH);
    if (note) item.note = note;
  }

  const favicon = pin.favicon?.trim();
  if (favicon && isHttpUrl(favicon)) item.favicon = favicon;

  return item;
};

export const buildSharedCollectionItems = (
  pins: Pin[],
  includeNotes: boolean,
): SharedCollectionItemInput[] => {
  const items: SharedCollectionItemInput[] = [];
  for (const pin of pins) {
    if (pin.deleted) continue;
    const item = toSharedCollectionItem(pin, includeNotes);
    if (!item) continue;
    items.push(item);
    if (items.length >= MAX_SHARED_COLLECTION_ITEMS) break;
  }
  return items;
};

const responseError = async (response: Response): Promise<Error> => {
  let message = `request failed (${response.status})`;
  try {
    const body = (await response.json()) as { error?: unknown };
    if (typeof body.error === "string" && body.error) message = body.error;
  } catch {
    // Non-JSON error bodies fall back to the status code.
  }
  return new Error(message);
};

const toDraftPayload = (input: SharedCollectionDraft): SharedCollectionDraft => ({
  title: input.title,
  description: input.description ?? "",
  tags: input.tags ?? [],
  items: input.items,
});

export const publishCollection = async (
  input: PublishCollectionInput,
): Promise<SharedCollectionRecord> => {
  const response = await fetch("/api/collections", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(toDraftPayload(input)),
  });
  if (!response.ok) throw await responseError(response);

  const body = (await response.json()) as {
    collection: SharedCollectionSummary;
    sharePath?: string;
    manageToken: string;
  };
  const record: SharedCollectionRecord = {
    id: body.collection.id,
    manageToken: body.manageToken,
    sharePath: body.sharePath || `/c/${body.collection.id}`,
    title: body.collection.title,
    itemCount: body.collection.itemCount,
    includeNotes: input.includeNotes,
    updatedAt: body.collection.updatedAt,
  };

  writeMap({ ...readMap(), [input.bundleId]: record });
  return record;
};

export const updateSharedCollection = async (
  input: UpdateSharedCollectionInput,
): Promise<SharedCollectionRecord> => {
  const lookupKey = input.bundleId ?? input.id;
  const existing = findRecordEntry(lookupKey);

  const response = await fetch(`/api/collections/${encodeURIComponent(input.id)}`, {
    method: "PATCH",
    headers: {
      "content-type": "application/json",
      "x-collection-token": input.manageToken,
    },
    body: JSON.stringify(toDraftPayload(input)),
  });

  if (!response.ok) {
    if (response.status === 404 && existing) {
      const next = { ...readMap() };
      delete next[existing.bundleId];
      writeMap(next);
    }
    throw await responseError(response);
  }

  const body = (await response.json()) as { collection: SharedCollectionSummary };
  const bundleId = existing?.bundleId ?? input.bundleId ?? body.collection.id;
  const record: SharedCollectionRecord = {
    id: body.collection.id,
    manageToken: input.manageToken,
    sharePath: existing?.record.sharePath || `/c/${body.collection.id}`,
    title: body.collection.title,
    itemCount: body.collection.itemCount,
    includeNotes: input.includeNotes,
    updatedAt: body.collection.updatedAt,
  };

  writeMap({ ...readMap(), [bundleId]: record });
  return record;
};

export const unpublishSharedCollection = async (bundleIdOrId: string): Promise<void> => {
  const existing = findRecordEntry(bundleIdOrId);
  if (!existing) return;

  const response = await fetch(`/api/collections/${encodeURIComponent(existing.record.id)}`, {
    method: "DELETE",
    headers: { "x-collection-token": existing.record.manageToken },
  });
  if (!response.ok && response.status !== 404) {
    throw await responseError(response);
  }

  const next = { ...readMap() };
  delete next[existing.bundleId];
  writeMap(next);
};
