import MiniSearch, { type SearchResult as MiniSearchResult } from "minisearch";
import { cosineSimilarity, hashedEmbedding } from "./embedding";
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

const semanticHits = (pins: Pin[], query: string, limit: number): SearchHit[] => {
  const queryVector = hashedEmbedding(query);
  return pins
    .filter((pin) => !pin.deleted && pin.embedding?.length)
    .map((pin) => ({ id: pin.id, score: cosineSimilarity(queryVector, pin.embedding ?? []) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
};

export const searchPins = (
  pins: Pin[],
  query: string,
  index = createSearchIndex(pins),
  limit = 40,
): Pin[] => {
  const trimmed = query.trim();
  const visible = pins.filter((pin) => !pin.deleted);
  if (!trimmed) return visible.sort((a, b) => b.createdAt - a.createdAt);

  const keyword = keywordHits(index, trimmed, limit * 2);
  const semantic = semanticHits(visible, trimmed, limit * 2);
  const fused = new Map<string, number>();

  for (const [rank, hit] of keyword.entries()) fused.set(hit.id, (fused.get(hit.id) ?? 0) + 1 / (60 + rank + 1));
  for (const [rank, hit] of semantic.entries()) {
    if (hit.score <= 0) continue;
    fused.set(hit.id, (fused.get(hit.id) ?? 0) + 1 / (60 + rank + 1));
  }

  return [...fused.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([id]) => visible.find((pin) => pin.id === id))
    .filter((pin): pin is Pin => Boolean(pin))
    .slice(0, limit);
};

export const relatedPins = (pins: Pin[], pinId: string, limit = 6): Pin[] => {
  const source = pins.find((pin) => pin.id === pinId);
  if (!source?.embedding?.length) return [];
  return pins
    .filter((pin) => !pin.deleted && pin.id !== pinId && pin.embedding?.length)
    .map((pin) => ({ pin, score: cosineSimilarity(source.embedding ?? [], pin.embedding ?? []) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ pin }) => pin);
};
