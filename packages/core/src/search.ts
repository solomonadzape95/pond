import MiniSearch, { type SearchResult as MiniSearchResult } from "minisearch";
import { cosineSimilarity, EMBEDDING_MODEL, hashedEmbedding, modelOf, SEMANTIC_MODEL, type QueryVectors } from "./embedding";

const SEMANTIC_MIN_SCORE = 0.3;
import type { Pin } from "./types";

type SearchDoc = {
  id: string;
  title: string;
  description: string;
  summary: string;
  tags: string;
  domain: string;
  note: string;
};

export type SearchHit = {
  id: string;
  score: number;
};

export const createSearchIndex = (pins: Pin[]) => {
  const index = new MiniSearch<SearchDoc>({
    fields: ["title", "description", "summary", "tags", "domain", "note"],
    storeFields: ["id"],
    idField: "id",
    searchOptions: {
      boost: { title: 3, tags: 2.5, summary: 1.5, description: 1 },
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
      })),
  );
  return index;
};

const keywordHits = (index: ReturnType<typeof createSearchIndex>, query: string, limit: number): SearchHit[] =>
  (index.search(query) as MiniSearchResult[]).slice(0, limit).map((hit) => ({
    id: String(hit.id),
    score: hit.score,
  }));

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

export const searchPins = (
  pins: Pin[],
  query: string,
  index = createSearchIndex(pins),
  limit = 40,
  options: { queryVectors?: QueryVectors } = {},
): Pin[] => {
  const trimmed = query.trim();
  const visible = pins.filter((pin) => !pin.deleted);
  if (!trimmed) return visible.sort((a, b) => b.createdAt - a.createdAt);

  const keyword = keywordHits(index, trimmed, limit * 2);
  const semantic = semanticLists(visible, trimmed, limit * 2, options.queryVectors ?? {});
  const fused = new Map<string, number>();
  const byId = new Map(visible.map((p) => [p.id, p]));

  for (const [rank, hit] of keyword.entries()) fused.set(hit.id, (fused.get(hit.id) ?? 0) + 1 / (60 + rank + 1));
  for (const list of semantic) {
    for (const [rank, hit] of list.entries()) {
      if (hit.score <= 0) continue;
      fused.set(hit.id, (fused.get(hit.id) ?? 0) + 1 / (60 + rank + 1));
    }
  }

  return [...fused.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([id]) => byId.get(id))
    .filter((pin): pin is Pin => Boolean(pin))
    .slice(0, limit);
};

export const relatedPins = (pins: Pin[], pinId: string, limit = 6): Pin[] => {
  const source = pins.find((pin) => pin.id === pinId);
  if (!source?.embedding?.length) return [];
  const sourceModel = modelOf(source);
  const sourceEmbedding = source.embedding;
  return pins
    .filter(
      (pin) =>
        !pin.deleted &&
        pin.id !== pinId &&
        pin.embedding?.length &&
        modelOf(pin) === sourceModel,
    )
    .map((pin) => ({ pin, score: cosineSimilarity(sourceEmbedding, pin.embedding ?? []) }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ pin }) => pin);
};
