import { describe, expect, it } from "vitest";
import { cosineSimilarity, embedPin, embeddingText, hashedEmbedding } from "./embedding";
import type { Pin } from "./types";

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

const base = {
  title: "Example",
  description: "Description",
  summary: "Summary",
  tags: ["design"],
  domain: "example.com",
  note: "Note",
};

describe("embeddingText", () => {
  it("includes selection, bounded readerText, and the protocol-stripped url", () => {
    const readerText = `${"article body ".repeat(200)}tailmarker`;
    const text = embeddingText({
      ...base,
      selection: "highlight quote",
      readerText,
      url: "https://docs.example.com/guides/dark-mode?utm_source=x#frag",
    });

    expect(text).toContain("highlight quote");
    expect(text).toContain("article body");
    expect(text).not.toContain("tailmarker");
    expect(text).toContain("docs.example.com/guides/dark-mode");
    expect(text).not.toContain("https://");
  });

  it("embeds selection and readerText content into the pin vector", () => {
    const rich: Pin = {
      id: "rich",
      url: "https://example.com/recipes/sourdough",
      urlCanonical: "https://example.com/recipes/sourdough",
      ...base,
      selection: "sourdough starter hydration",
      readerText: "fermentation schedule and folding technique",
      status: "ready",
      createdAt: 1,
      updatedAt: 1,
    };
    const plain: Pin = {
      ...rich,
      url: "https://example.com/unrelated",
      urlCanonical: "https://example.com/unrelated",
      selection: undefined,
      readerText: undefined,
    };
    const target = hashedEmbedding("sourdough starter hydration");

    expect(cosineSimilarity(embedPin(rich), target)).toBeGreaterThan(
      cosineSimilarity(embedPin(plain), target),
    );
  });
});
