import { describe, expect, it } from "vitest";
import { EMBEDDING_MODEL, SEMANTIC_MODEL, hashedEmbedding } from "./embedding";
import { keyphraseCandidates, mergeTags, pickKeyphrases } from "./keyphrases";
import { relatedPins, searchPins } from "./search";
import type { Pin } from "./types";

describe("keyphraseCandidates", () => {
  it("keeps content words and bigrams and drops stopwords, numbers, and web noise", () => {
    const candidates = keyphraseCandidates({
      title: "The Best Dark Mode Design Gallery | Home",
      description: "A curated gallery of 300 dark mode websites.",
    });
    expect(candidates).toContain("dark mode");
    expect(candidates).toContain("gallery");
    expect(candidates).not.toContain("the");
    expect(candidates).not.toContain("home");
    expect(candidates).not.toContain("300");
    expect(candidates.indexOf("dark mode")).toBeLessThan(candidates.indexOf("websites"));
  });
});

describe("pickKeyphrases", () => {
  it("prefers relevant phrases and avoids near-duplicates", () => {
    const doc = [1, 0, 0];
    const candidates = ["dark mode", "dark modes", "typography", "unrelated"];
    const vectors = [
      [0.95, 0.31, 0],
      [0.94, 0.33, 0],
      [0.7, 0, 0.71],
      [0, 1, 0],
    ];
    const picked = pickKeyphrases(doc, candidates, vectors, { count: 2 });
    expect(picked[0]).toBe("dark mode");
    expect(picked).toContain("typography");
    expect(picked).not.toContain("unrelated");
  });
});

describe("mergeTags", () => {
  it("appends new tags without overlapping existing ones", () => {
    expect(mergeTags(["web design"], ["design", "typography", "grids"], 3)).toEqual([
      "web design",
      "typography",
      "grids",
    ]);
  });
});

const pin = (id: string, title: string, embedding: number[], model?: string): Pin => ({
  id,
  url: `https://example.com/${id}`,
  urlCanonical: `https://example.com/${id}`,
  domain: "example.com",
  title,
  description: "",
  summary: "",
  tags: [],
  embedding,
  embeddingModel: model,
  status: "ready",
  createdAt: 1,
  updatedAt: 1,
});

describe("mixed embedding models", () => {
  it("never compares vectors from different models", () => {
    const semantic = [1, 0, 0];
    const pins = [
      pin("a", "night theme", semantic, SEMANTIC_MODEL),
      pin("b", "dark mode", hashedEmbedding("dark mode"), EMBEDDING_MODEL),
      pin("c", "sunrise", [0.5, 0.5, 0], SEMANTIC_MODEL),
    ];
    const related = relatedPins(pins, "a").map((item) => item.id);
    expect(related).toEqual(["c"]);
  });

  it("ranks semantic pins with the semantic query vector", () => {
    const pins = [
      pin("a", "night theme ideas", [1, 0, 0], SEMANTIC_MODEL),
      pin("c", "sunrise photos", [0, 1, 0], SEMANTIC_MODEL),
    ];
    const results = searchPins(pins, "dark mode", undefined, 40, {
      queryVectors: { [SEMANTIC_MODEL]: [0.9, 0.1, 0] },
    }).map((item) => item.id);
    expect(results[0]).toBe("a");
  });
});
