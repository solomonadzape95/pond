import { describe, expect, it } from "vitest";
import { cosineSimilarity, hashedEmbedding } from "./embedding";

describe("hashedEmbedding", () => {
  it("normalizes vectors", () => {
    const vector = hashedEmbedding("dark mode web design");
    const norm = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0));
    expect(norm).toBeCloseTo(1, 5);
  });

  it("scores related text higher than unrelated text", () => {
    const a = hashedEmbedding("dark mode website design inspiration");
    const b = hashedEmbedding("dark theme web design portfolio");
    const c = hashedEmbedding("protein folding molecular biology");
    expect(cosineSimilarity(a, b)).toBeGreaterThan(cosineSimilarity(a, c));
  });
});
