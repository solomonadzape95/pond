import type { Pin } from "./types";

export type BundleFilterState = "all" | "yes" | "no";

export type SavedBundle = {
  id: string;
  name: string;
  query: string;
  anyTags: string[];
  allTags: string[];
  excludedTags: string[];
  unread: BundleFilterState;
  archived: BundleFilterState;
  order: number;
  createdAt: number;
};

type BundlePin = Pick<
  Pin,
  "title" | "description" | "summary" | "tags" | "domain" | "note" | "url" | "selection" | "deleted"
> & {
  unread?: boolean;
  archived?: boolean;
  readerText?: string;
};

const normalizeTag = (value: string): string => value.trim().toLowerCase().replace(/\s+/g, " ");

const normalizeTags = (tags: readonly string[] | undefined): string[] => {
  const result: string[] = [];
  const seen = new Set<string>();
  for (const raw of tags ?? []) {
    if (typeof raw !== "string") continue;
    const tag = normalizeTag(raw);
    if (!tag || seen.has(tag)) continue;
    seen.add(tag);
    result.push(tag);
  }
  return result;
};

const makeBundleId = (existing: SavedBundle[]): string => {
  const taken = new Set(existing.map((bundle) => bundle.id));
  const cryptoObj = globalThis.crypto;
  for (let attempt = 0; attempt < 10; attempt++) {
    const id =
      typeof cryptoObj?.randomUUID === "function"
        ? cryptoObj.randomUUID()
        : `bundle-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    if (!taken.has(id)) return id;
  }
  return `bundle-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
};

const nextOrder = (existing: SavedBundle[]): number => {
  if (existing.length === 0) return 0;
  let maxOrder = -1;
  for (const bundle of existing) {
    if (typeof bundle.order === "number" && Number.isFinite(bundle.order)) {
      maxOrder = Math.max(maxOrder, bundle.order);
    }
  }
  return Math.max(existing.length, maxOrder + 1);
};

export const createBundle = (
  input: Partial<Omit<SavedBundle, "id" | "createdAt">> & { name: string },
  existing: SavedBundle[],
): SavedBundle => {
  const name = typeof input.name === "string" ? input.name.trim() : "";
  return {
    id: makeBundleId(existing),
    name: name || "Untitled bundle",
    query: typeof input.query === "string" ? input.query.trim() : "",
    anyTags: normalizeTags(input.anyTags),
    allTags: normalizeTags(input.allTags),
    excludedTags: normalizeTags(input.excludedTags),
    unread: input.unread === "yes" || input.unread === "no" ? input.unread : "all",
    archived: input.archived === "yes" || input.archived === "no" ? input.archived : "all",
    order:
      typeof input.order === "number" && Number.isFinite(input.order)
        ? input.order
        : nextOrder(existing),
    createdAt: Date.now(),
  };
};

/** Splits a search string on whitespace while keeping quoted segments intact. */
const splitSearchTokens = (input: string): string[] => {
  const tokens: string[] = [];
  let current = "";
  let quote: string | null = null;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i]!;
    if (quote) {
      current += ch;
      if (ch === "\\" && i + 1 < input.length) {
        current += input[++i]!;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }
    if (/\s/.test(ch)) {
      if (current) {
        tokens.push(current);
        current = "";
      }
      continue;
    }
    current += ch;
  }
  if (current) tokens.push(current);
  return tokens;
};

const unquote = (value: string): string => {
  if (value.length >= 2) {
    const first = value[0];
    const last = value[value.length - 1];
    if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
      return value.slice(1, -1).replace(/\\(["'\\])/g, "$1");
    }
  }
  return value;
};

export const bundleFromSearch = (
  name: string,
  searchQuery: string,
  existing: SavedBundle[],
): SavedBundle => {
  const anyTags: string[] = [];
  const allTags: string[] = [];
  const excludedTags: string[] = [];
  const freeText: string[] = [];
  let unread: BundleFilterState = "all";
  let archived: BundleFilterState = "all";

  for (const token of splitSearchTokens(searchQuery)) {
    if (token.startsWith("-#")) {
      const tag = normalizeTag(unquote(token.slice(2)));
      if (tag) excludedTags.push(tag);
      continue;
    }
    if (token.startsWith("#")) {
      const tag = normalizeTag(unquote(token.slice(1)));
      if (tag) allTags.push(tag);
      continue;
    }

    const lower = token.toLowerCase();
    if (lower === "is:unread" || lower === "-is:read") {
      unread = "yes";
      continue;
    }
    if (lower === "is:read" || lower === "-is:unread") {
      unread = "no";
      continue;
    }
    if (lower === "is:archived") {
      archived = "yes";
      continue;
    }
    if (lower === "is:unarchived" || lower === "is:active" || lower === "-is:archived") {
      archived = "no";
      continue;
    }

    if (token) freeText.push(token);
  }

  return createBundle(
    {
      name,
      query: freeText.join(" "),
      anyTags,
      allTags,
      excludedTags,
      unread,
      archived,
    },
    existing,
  );
};

const queryTerms = (query: string): string[] => {
  const terms: string[] = [];
  for (const token of splitSearchTokens(query)) {
    const value = unquote(token).trim().toLowerCase();
    if (value) terms.push(value);
  }
  return terms;
};

export const matchesBundle = (pin: BundlePin, bundle: SavedBundle): boolean => {
  if (pin.deleted) return false;

  if (bundle.unread === "yes" && !pin.unread) return false;
  if (bundle.unread === "no" && pin.unread) return false;
  if (bundle.archived === "yes" && !pin.archived) return false;
  if (bundle.archived === "no" && pin.archived) return false;

  const pinTags = new Set(normalizeTags(pin.tags));
  const anyTags = normalizeTags(bundle.anyTags);
  const allTags = normalizeTags(bundle.allTags);
  const excludedTags = normalizeTags(bundle.excludedTags);

  if (excludedTags.some((tag) => pinTags.has(tag))) return false;
  if (allTags.some((tag) => !pinTags.has(tag))) return false;
  if (anyTags.length > 0 && !anyTags.some((tag) => pinTags.has(tag))) return false;

  const terms = queryTerms(typeof bundle.query === "string" ? bundle.query : "");
  if (terms.length > 0) {
    const haystack = [
      pin.title,
      pin.description,
      pin.summary,
      pin.note ?? "",
      pin.url,
      pin.selection ?? "",
      pin.domain,
      pin.readerText ?? "",
      normalizeTags(pin.tags).join(" "),
    ]
      .join("\n")
      .toLowerCase();

    for (const term of terms) {
      if (!haystack.includes(term)) return false;
    }
  }

  return true;
};

export const filterPinsByBundle = <T extends BundlePin>(pins: T[], bundle: SavedBundle): T[] =>
  pins.filter((pin) => matchesBundle(pin, bundle));

const formatTagToken = (tag: string): string => {
  const normalized = normalizeTag(tag);
  return /\s/.test(normalized) ? `#"${normalized.replace(/"/g, '\\"')}"` : `#${normalized}`;
};

export const bundleToSearchQuery = (bundle: SavedBundle): string => {
  const parts: string[] = [];
  const query = typeof bundle.query === "string" ? bundle.query.trim() : "";
  if (query) parts.push(query);

  const allTags = normalizeTags(bundle.allTags);
  const anyTags = normalizeTags(bundle.anyTags).filter((tag) => !allTags.includes(tag));
  const excludedTags = normalizeTags(bundle.excludedTags);

  for (const tag of allTags) parts.push(formatTagToken(tag));
  for (const tag of anyTags) parts.push(formatTagToken(tag));
  for (const tag of excludedTags) parts.push(`-${formatTagToken(tag)}`);

  if (bundle.unread === "yes") parts.push("is:unread");
  else if (bundle.unread === "no") parts.push("is:read");

  if (bundle.archived === "yes") parts.push("is:archived");
  else if (bundle.archived === "no") parts.push("-is:archived");

  return parts.join(" ");
};

export const reorderBundles = (
  bundles: SavedBundle[],
  id: string,
  newIndex: number,
): SavedBundle[] => {
  const currentIndex = bundles.findIndex((bundle) => bundle.id === id);
  if (currentIndex === -1) return bundles;

  const clamped = Math.max(
    0,
    Math.min(
      bundles.length - 1,
      Number.isFinite(newIndex) ? Math.trunc(newIndex) : currentIndex,
    ),
  );

  const next = bundles.slice();
  const [moved] = next.splice(currentIndex, 1);
  next.splice(clamped, 0, moved!);
  return next.map((bundle, index) => ({ ...bundle, order: index }));
};
