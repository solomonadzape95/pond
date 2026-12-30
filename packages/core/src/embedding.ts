import type { Pin } from "./types";

const STOPWORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "been", "but", "by", "can", "co", "com", "do",
  "does", "for", "from", "had", "has", "have", "he", "her", "his", "how", "htm", "html", "http",
  "https", "i", "if", "in", "into", "io", "is", "it", "its", "just", "me", "more", "most", "my",
  "net", "no", "not", "of", "on", "or", "org", "our", "out", "she", "so", "some", "than", "that",
  "the", "their", "them", "then", "there", "these", "they", "this", "to", "up", "us", "was", "we",
  "were", "what", "when", "where", "which", "who", "why", "will", "with", "www", "you", "your",
]);

const tokenize = (text: string): string[] =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(/\s+/)
    .filter((token) => token.length > 1 && !STOPWORDS.has(token));

const fnv1a = (value: string): number => {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
};

export const EMBEDDING_MODEL = "hash-v1";
/** The optional in-browser sentence model (MiniLM-L6-v2, 8-bit, 384 dims). */
export const SEMANTIC_MODEL = "minilm-l6-v2-q8";
/** Embeddings from these models are kept; anything else is recomputed. */
export const KNOWN_EMBEDDING_MODELS: ReadonlySet<string> = new Set([EMBEDDING_MODEL, SEMANTIC_MODEL]);

export const modelOf = (pin: Pick<Pin, "embeddingModel">): string => pin.embeddingModel || EMBEDDING_MODEL;

/** A query embedded per model; vectors from different models are never compared. */
export type QueryVectors = Partial<Record<string, number[]>>;
export const EMBEDDING_DIMENSIONS = 384;

/**
 * A deliberately small, dependency-free lexical embedder. It is a real
 * embedding (not a keyword list): tokens and bigrams are hashed into a fixed
 * vector, weighted, and normalized. It keeps the MVP offline and instant while
 * leaving a clean seam for a neural embedding model later.
 */
export const hashedEmbedding = (text: string, dimensions = EMBEDDING_DIMENSIONS): number[] => {
  const tokens = tokenize(text);
  const vector = new Float32Array(dimensions);
  const counts = new Map<string, number>();

  const add = (term: string, weight: number) => {
    const index = fnv1a(term) % dimensions;
    const sign = (fnv1a(`sign:${term}`) & 1) === 0 ? 1 : -1;
    vector[index] = (vector[index] ?? 0) + sign * weight;
  };

  for (const token of tokens) counts.set(token, (counts.get(token) ?? 0) + 1);
  for (const [token, count] of counts) add(token, 1 + Math.log(count));
  for (let i = 0; i < tokens.length - 1; i += 1) add(`${tokens[i]} ${tokens[i + 1]}`, 0.55);

  let norm = 0;
  for (const value of vector) norm += value * value;
  norm = Math.sqrt(norm);
  if (norm === 0) return Array.from(vector);
  return Array.from(vector, (value) => value / norm);
};

const READER_TEXT_EMBED_LIMIT = 2000;

const stripProtocol = (url: string | undefined): string =>
  url ? url.replace(/^[a-z][a-z0-9+.-]*:\/\//i, "") : "";

export const embeddingText = (
  pin: Pick<Pin, "title" | "description" | "summary" | "tags" | "domain" | "note"> & {
    selection?: string;
    readerText?: string;
    url?: string;
  },
): string =>
  [
    pin.title,
    pin.description,
    pin.summary,
    pin.tags.join(" "),
    pin.domain,
    pin.note,
    pin.selection,
    pin.readerText?.slice(0, READER_TEXT_EMBED_LIMIT),
    stripProtocol(pin.url),
  ]
    .filter(Boolean)
    .join(" ");

export const embedPin = (pin: Pin): number[] => hashedEmbedding(embeddingText(pin));

export const cosineSimilarity = (a: number[], b: number[]): number => {
  const length = Math.min(a.length, b.length);
  let dot = 0;
  for (let i = 0; i < length; i += 1) dot += (a[i] ?? 0) * (b[i] ?? 0);
  return dot;
};
