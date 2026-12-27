import { describe, expect, it } from "vitest";
import { embedPin, SEMANTIC_MODEL } from "./embedding";
import { relatedPins, searchPins } from "./search";
import type { Pin } from "./types";

const pin = (overrides: Partial<Pin> = {}): Pin => ({
  id: "pin-1",
  url: "https://example.com",
  urlCanonical: "https://example.com/",
  domain: "example.com",
  title: "Example",
  description: "A pin",
  summary: "A pin",
  tags: [],
  status: "ready",
  createdAt: 1,
  updatedAt: 1,
  ...overrides,
});

describe("searchPins", () => {
  it("returns visible pins newest first for an empty query", () => {
    const pins = [
      pin({ id: "old", createdAt: 10, updatedAt: 10 }),
      pin({ id: "new", createdAt: 30, updatedAt: 30 }),
      pin({ id: "middle", createdAt: 20, updatedAt: 20 }),
      pin({ id: "deleted", createdAt: 40, updatedAt: 40, deleted: true }),
    ];

    expect(searchPins(pins, "").map((item) => item.id)).toEqual(["new", "middle", "old"]);
    expect(searchPins(pins, "   ").map((item) => item.id)).toEqual(["new", "middle", "old"]);
  });

  it("fuses keyword and semantic hits", () => {
    const both = pin({
      id: "both",
      title: "banana bread",
      description: "banana",
      summary: "banana",
      tags: ["banana"],
    });
    both.embedding = embedPin(both);

    const semantic = pin({
      id: "semantic",
      title: "Orbital mechanics",
      description: "space",
      summary: "space",
      embeddingModel: SEMANTIC_MODEL,
      embedding: [1, 0, 0],
    });

    const keywordOnly = pin({
      id: "keyword-only",
      title: "banana split",
      description: "banana",
      summary: "banana",
    });

    const hits = searchPins([semantic, keywordOnly, both], "banana", undefined, 10, {
      queryVectors: { [SEMANTIC_MODEL]: [1, 0, 0] },
    });

    expect(hits.map((item) => item.id)).toEqual(["both", "semantic", "keyword-only"]);
  });
});

describe("relatedPins", () => {
  const pins = [
    pin({ id: "source", embedding: [1, 0, 0] }),
    pin({ id: "close", embedding: [1, 0, 0] }),
    pin({ id: "mid", embedding: [0.8, 0.6, 0] }),
    pin({ id: "orthogonal", embedding: [0, 1, 0] }),
    pin({ id: "opposite", embedding: [-1, 0, 0] }),
    pin({ id: "other-model", embedding: [1, 0, 0], embeddingModel: SEMANTIC_MODEL }),
    pin({ id: "deleted", embedding: [1, 0, 0], deleted: true }),
    pin({ id: "no-embedding" }),
    pin({ id: "empty-embedding", embedding: [] }),
  ];

  it("orders same-model visible pins by positive similarity", () => {
    expect(relatedPins(pins, "source").map((item) => item.id)).toEqual(["close", "mid"]);
    expect(relatedPins(pins, "source", 1).map((item) => item.id)).toEqual(["close"]);
  });

  it("returns nothing when the source or its embedding is missing", () => {
    expect(relatedPins(pins, "missing")).toEqual([]);
    expect(relatedPins(pins, "no-embedding")).toEqual([]);
    expect(relatedPins(pins, "empty-embedding")).toEqual([]);
  });
});
