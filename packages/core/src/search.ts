import MiniSearch, { type SearchResult as MiniSearchResult } from "minisearch";
import { cosineSimilarity, EMBEDDING_MODEL, hashedEmbedding, modelOf, SEMANTIC_MODEL, type QueryVectors } from "./embedding";

const SEMANTIC_MIN_SCORE = 0.3;
import type { Pin } from "./types";

const READER_INDEX_LIMIT = 6000;

type SearchDoc = {
  id: string;
  title: string;
  description: string;
  summary: string;
  tags: string;
  domain: string;
  note: string;
  selection: string;
  url: string;
  readerText: string;
};

export type SearchHit = {
  id: string;
  score: number;
};

export const createSearchIndex = (pins: Pin[]) => {
  const index = new MiniSearch<SearchDoc>({
    fields: [
      "title",
      "description",
      "summary",
      "tags",
      "domain",
      "note",
      "selection",
      "url",
      "readerText",
    ],
    storeFields: ["id"],
    idField: "id",
    searchOptions: {
      boost: {
        title: 3,
        tags: 2.5,
        note: 2,
        selection: 2,
        summary: 1.5,
        description: 1,
        url: 1,
        readerText: 0.7,
      },
      fuzzy: 0.2,
      prefix: true,
    },
  });
  index.addAll(
    pins
      .filter((pin) => !pin.deleted)
      .map((pin) => ({
        id: pin.id,
        title: pin.title,
        description: pin.description,
        summary: pin.summary,
        tags: pin.tags.join(" "),
        domain: pin.domain,
        note: pin.note ?? "",
        selection: pin.selection ?? "",
        url: pin.url,
        readerText: (pin.readerText ?? "").slice(0, READER_INDEX_LIMIT),
      })),
  );
  return index;
};

const keywordHits = (
  index: ReturnType<typeof createSearchIndex>,
  query: string,
  limit: number,
  allowedIds?: Set<string>,
): SearchHit[] => {
  let results: MiniSearchResult[];
  try {
    results = index.search(query) as MiniSearchResult[];
  } catch {
    return [];
  }
  return results
    .filter((hit) => !allowedIds || allowedIds.has(String(hit.id)))
    .slice(0, limit)
    .map((hit) => ({
      id: String(hit.id),
      score: hit.score,
    }));
};

/**
 * One ranked list per embedding model. A pin is only compared with a query
 * vector from its own model; pins from a model with no query vector are left
 * to keyword search.
 */
const semanticLists = (pins: Pin[], query: string, limit: number, vectors: QueryVectors): SearchHit[][] => {
  const queryFor: QueryVectors = { [EMBEDDING_MODEL]: hashedEmbedding(query), ...vectors };
  const groups = new Map<string, SearchHit[]>();
  for (const pin of pins) {
    if (pin.deleted || !pin.embedding?.length) continue;
    const model = modelOf(pin);
    const vector = queryFor[model];
    if (!vector) continue;
    const list = groups.get(model) ?? [];
    const score = cosineSimilarity(vector, pin.embedding);
    // Sentence-model scores for unrelated text sit around 0-0.2; anything
    // below the floor is noise, not a match.
    if (score < (model === SEMANTIC_MODEL ? SEMANTIC_MIN_SCORE : 0)) continue;
    list.push({ id: pin.id, score });
    groups.set(model, list);
  }
  return [...groups.values()].map((list) => list.sort((a, b) => b.score - a.score).slice(0, limit));
};

export type ParsedSearchQuery = {
  includeTags: string[];
  excludeTags: string[];
  includeDomains: string[];
  excludeDomains: string[];
  phrases: string[];
  unread: "any" | "yes" | "no";
  archived: "any" | "yes" | "no";
  freeText: string;
};

type QueryToken = { text: string; quoted: boolean };

const tokenizeSearchQuery = (raw: string): QueryToken[] => {
  const tokens: QueryToken[] = [];
  let i = 0;
  while (i < raw.length) {
    while (i < raw.length && /\s/.test(raw[i] ?? "")) i += 1;
    if (i >= raw.length) break;
    let text = "";
    let quoted = false;
    while (i < raw.length && !/\s/.test(raw[i] ?? "")) {
      if (raw[i] === '"') {
        quoted = true;
        i += 1;
        while (i < raw.length && raw[i] !== '"') {
          text += raw[i] ?? "";
          i += 1;
        }
        if (i < raw.length && raw[i] === '"') i += 1;
      } else {
        text += raw[i] ?? "";
        i += 1;
      }
    }
    if (text || quoted) tokens.push({ text, quoted });
  }
  return tokens;
};

type ParsedTerm =
  | { kind: "includeTag" | "excludeTag" | "includeDomain" | "excludeDomain"; value: string }
  | { kind: "unread"; value: "yes" | "no" }
  | { kind: "archived"; value: "yes" | "no" }
  | { kind: "phrase"; value: string }
  | { kind: "text"; value: string };

const isOperatorBody = (value: string): boolean => {
  const lower = value.toLowerCase();
  return (
    value.startsWith("#") ||
    lower.startsWith("tag:") ||
    lower.startsWith("site:") ||
    lower.startsWith("is:")
  );
};

const classifyQueryToken = (token: QueryToken, negate: boolean): ParsedTerm => {
  const raw = token.text;
  let body = raw;
  let negative = negate;
  if (raw.startsWith("-") && raw.length > 1 && isOperatorBody(raw.slice(1))) {
    body = raw.slice(1);
    negative = true;
  }
  const bodyLower = body.toLowerCase();

  if (body.startsWith("#")) {
    const value = body.slice(1).trim().toLowerCase();
    if (!value) return { kind: "text", value: raw };
    return { kind: negative ? "excludeTag" : "includeTag", value };
  }
  if (bodyLower.startsWith("tag:")) {
    const value = body.slice(4).trim().toLowerCase();
    if (!value) return { kind: "text", value: raw };
    return { kind: negative ? "excludeTag" : "includeTag", value };
  }
  if (bodyLower.startsWith("site:")) {
    const value = body.slice(5).trim().toLowerCase().replace(/^www\./, "");
    if (!value) return { kind: "text", value: raw };
    return { kind: negative ? "excludeDomain" : "includeDomain", value };
  }
  if (bodyLower.startsWith("is:")) {
    const flag = body.slice(3).trim().toLowerCase();
    if (flag === "unread") return { kind: "unread", value: negative ? "no" : "yes" };
    if (flag === "read") return { kind: "unread", value: negative ? "yes" : "no" };
    if (flag === "archived") return { kind: "archived", value: negative ? "no" : "yes" };
    if (flag === "active") return { kind: "archived", value: negative ? "yes" : "no" };
    return { kind: "text", value: raw };
  }
  if (token.quoted) {
    const value = body.trim();
    if (!value) return { kind: "text", value: "" };
    return { kind: "phrase", value };
  }
  return { kind: "text", value: raw };
};

export const parseSearchQuery = (raw: string): ParsedSearchQuery => {
  const result: ParsedSearchQuery = {
    includeTags: [],
    excludeTags: [],
    includeDomains: [],
    excludeDomains: [],
    phrases: [],
    unread: "any",
    archived: "any",
    freeText: "",
  };
  const source = typeof raw === "string" ? raw : "";
  const tokens = tokenizeSearchQuery(source);
  const freeTextParts: string[] = [];
  const pushUnique = (list: string[], value: string) => {
    if (!list.includes(value)) list.push(value);
  };
  const apply = (term: ParsedTerm) => {
    switch (term.kind) {
      case "includeTag":
        pushUnique(result.includeTags, term.value);
        break;
      case "excludeTag":
        pushUnique(result.excludeTags, term.value);
        break;
      case "includeDomain":
        pushUnique(result.includeDomains, term.value);
        break;
      case "excludeDomain":
        pushUnique(result.excludeDomains, term.value);
        break;
      case "unread":
        result.unread = term.value;
        break;
      case "archived":
        result.archived = term.value;
        break;
      case "phrase":
        pushUnique(result.phrases, term.value);
        break;
      case "text":
        if (term.value) freeTextParts.push(term.value);
        break;
    }
  };

  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (!token) continue;
    const next = tokens[i + 1];
    if (!token.quoted && token.text.toLowerCase() === "not" && next) {
      const term = classifyQueryToken(next, true);
      const negatable =
        term.kind === "includeTag" ||
        term.kind === "excludeTag" ||
        term.kind === "includeDomain" ||
        term.kind === "excludeDomain" ||
        term.kind === "unread" ||
        term.kind === "archived";
      if (negatable) {
        apply(term);
        i += 1;
        continue;
      }
    }
    apply(classifyQueryToken(token, false));
  }
  result.freeText = freeTextParts.join(" ").trim();
  return result;
};

const matchesDomain = (domain: string, site: string): boolean => {
  const host = domain.toLowerCase().replace(/^www\./, "");
  const target = site.toLowerCase().replace(/^www\./, "");
  if (!target) return false;
  return host === target || host.endsWith(`.${target}`);
};

const pinSearchText = (pin: Pin): string =>
  [
    pin.title,
    pin.description,
    pin.summary,
    pin.note,
    pin.selection,
    pin.url,
    pin.readerText,
    pin.tags.join(" "),
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

const tagKey = (value: string): string =>
  value.trim().toLowerCase().replace(/[\s-]+/g, "-");

const matchesStructuredFilters = (
  pin: Pin,
  parsed: ParsedSearchQuery,
  includeArchived: boolean,
): boolean => {
  if (pin.deleted) return false;

  if (parsed.archived === "yes") {
    if (!pin.archived) return false;
  } else if (parsed.archived === "no") {
    if (pin.archived) return false;
  } else if (!includeArchived && pin.archived) {
    return false;
  }

  if (parsed.unread === "yes" && !pin.unread) return false;
  if (parsed.unread === "no" && pin.unread) return false;

  const tags = pin.tags.map(tagKey);
  if (parsed.includeTags.some((tag) => !tags.includes(tagKey(tag)))) return false;
  if (parsed.excludeTags.some((tag) => tags.includes(tagKey(tag)))) return false;
  if (parsed.includeDomains.some((site) => !matchesDomain(pin.domain, site))) return false;
  if (parsed.excludeDomains.some((site) => matchesDomain(pin.domain, site))) return false;

  if (parsed.phrases.length) {
    const text = pinSearchText(pin);
    if (parsed.phrases.some((phrase) => !text.includes(phrase.toLowerCase()))) return false;
  }
  return true;
};

export const searchPins = (
  pins: Pin[],
  query: string,
  index = createSearchIndex(pins),
  limit = 40,
  options: { queryVectors?: QueryVectors; includeArchived?: boolean } = {},
): Pin[] => {
  const parsed = parseSearchQuery(query);
  const includeArchived = options.includeArchived === true;
  const visible = pins.filter((pin) => matchesStructuredFilters(pin, parsed, includeArchived));
  if (!parsed.freeText) {
    return [...visible].sort((a, b) => b.createdAt - a.createdAt).slice(0, limit);
  }

  const byId = new Map(visible.map((pin) => [pin.id, pin]));
  const allowedIds = new Set(byId.keys());
  const keyword = keywordHits(index, parsed.freeText, limit * 2, allowedIds);
  const semantic = semanticLists(visible, parsed.freeText, limit * 2, options.queryVectors ?? {});
  const fused = new Map<string, number>();

  for (const [rank, hit] of keyword.entries()) {
    if (!byId.has(hit.id)) continue;
    fused.set(hit.id, (fused.get(hit.id) ?? 0) + 1 / (60 + rank + 1));
  }
  for (const list of semantic) {
    for (const [rank, hit] of list.entries()) {
      if (hit.score <= 0 || !byId.has(hit.id)) continue;
      fused.set(hit.id, (fused.get(hit.id) ?? 0) + 1 / (60 + rank + 1));
    }
  }

  return [...fused.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([id]) => byId.get(id))
    .filter((pin): pin is Pin => Boolean(pin))
    .slice(0, limit);
};

const MIN_RELATED_SCORE_HASH = 0.28;
const MIN_RELATED_SCORE_SEMANTIC = 0.42;

export const relatedPins = (pins: Pin[], pinId: string, limit = 6): Pin[] => {
  const source = pins.find((pin) => pin.id === pinId);
  if (!source?.embedding?.length) return [];
  const sourceModel = modelOf(source);
  const sourceEmbedding = source.embedding;
  const minScore =
    sourceModel === SEMANTIC_MODEL ? MIN_RELATED_SCORE_SEMANTIC : MIN_RELATED_SCORE_HASH;
  return pins
    .filter(
      (pin) =>
        !pin.deleted &&
        pin.id !== pinId &&
        pin.embedding?.length &&
        modelOf(pin) === sourceModel,
    )
    .map((pin) => ({ pin, score: cosineSimilarity(sourceEmbedding, pin.embedding ?? []) }))
    .filter(({ score }) => score >= minScore)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ pin }) => pin);
};
