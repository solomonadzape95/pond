import { cosineSimilarity } from "./embedding";
import type { Pin } from "./types";

/**
 * KeyBERT-style tags. Candidate words and two-word phrases come from the
 * drop's own text; a sentence model embeds the drop and each candidate, and
 * the phrases closest to the drop's meaning win. Maximal marginal relevance
 * keeps them from repeating each other ("web design", "website design").
 *
 * Pure: the caller supplies the vectors, so this works with any model.
 */

const STOPWORDS = new Set([
  "a", "about", "after", "all", "also", "an", "and", "any", "are", "as", "at", "be", "been",
  "best", "but", "by", "can", "com", "do", "does", "each", "every", "for", "free", "from",
  "get", "had", "has", "have", "here", "home", "how", "html", "http", "https", "i", "if",
  "in", "into", "is", "it", "its", "just", "like", "login", "make", "me", "more", "most",
  "my", "new", "no", "not", "now", "of", "official", "on", "one", "only", "or", "our",
  "out", "page", "site", "so", "some", "than", "that", "the", "their", "them", "then",
  "there", "these", "they", "this", "to", "up", "us", "use", "using", "via", "was", "way",
  "we", "website", "were", "what", "when", "where", "which", "who", "why", "will", "with",
  "www", "you", "your",
]);

const MAX_CANDIDATES = 40;
const MAX_TAG_LENGTH = 32;

const words = (text: string): string[] =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]+/gu, " ")
    .split(/\s+/)
    .map((word) => word.replace(/^-+|-+$/g, ""))
    .filter(Boolean);

const usable = (word: string): boolean =>
  word.length > 2 && word.length <= 20 && !STOPWORDS.has(word) && !/^\d+$/.test(word);

/** Unigrams and bigrams from the drop's visible text, most frequent first. */
export const keyphraseCandidates = (
  pin: Pick<Pin, "title" | "description" | "selection" | "note">,
): string[] => {
  const counts = new Map<string, number>();
  const add = (phrase: string, weight: number) => {
    if (phrase.length > MAX_TAG_LENGTH) return;
    counts.set(phrase, (counts.get(phrase) ?? 0) + weight);
  };
  // The title counts more than the body, as it does for a reader.
  const sources: Array<[string | undefined, number]> = [
    [pin.title, 3],
    [pin.description, 1],
    [pin.selection, 1],
    [pin.note, 2],
  ];
  for (const [text, weight] of sources) {
    if (!text) continue;
    const list = words(text);
    for (let index = 0; index < list.length; index += 1) {
      const word = list[index]!;
      if (!usable(word)) continue;
      add(word, weight);
      const next = list[index + 1];
      if (next && usable(next)) add(`${word} ${next}`, weight * 1.2);
    }
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, MAX_CANDIDATES)
    .map(([phrase]) => phrase);
};

/**
 * Picks up to `count` candidates by maximal marginal relevance. `diversity`
 * 0 ranks by relevance only; 1 favours phrases unlike those already picked.
 * Phrases below `minScore` relevance are dropped.
 */
export const pickKeyphrases = (
  documentVector: number[],
  candidates: string[],
  candidateVectors: number[][],
  { count = 3, diversity = 0.55, minScore = 0.28 }: { count?: number; diversity?: number; minScore?: number } = {},
): string[] => {
  const relevance = candidateVectors.map((vector) => cosineSimilarity(documentVector, vector));
  const remaining = candidates.map((_, index) => index).filter((index) => relevance[index]! >= minScore);
  const picked: number[] = [];
  while (picked.length < count && remaining.length) {
    let best = -1;
    let bestScore = -Infinity;
    for (const index of remaining) {
      const redundancy = picked.length
        ? Math.max(...picked.map((other) => cosineSimilarity(candidateVectors[index]!, candidateVectors[other]!)))
        : 0;
      const score = (1 - diversity) * relevance[index]! - diversity * redundancy;
      if (score > bestScore) {
        bestScore = score;
        best = index;
      }
    }
    picked.push(best);
    remaining.splice(remaining.indexOf(best), 1);
  }
  return picked.map((index) => candidates[index]!);
};

/**
 * Adds model tags after the existing ones, skipping any that overlap a tag
 * already there ("design" next to "web design"). At most `max` tags total.
 */
export const mergeTags = (existing: string[], suggested: string[], max = 6): string[] => {
  const tags = [...existing];
  for (const tag of suggested) {
    if (tags.length >= max) break;
    const overlaps = tags.some((current) => current === tag || current.includes(tag) || tag.includes(current));
    if (!overlaps) tags.push(tag);
  }
  return tags;
};
