import { describe, expect, it } from "vitest";
import { embedPin, SEMANTIC_MODEL } from "./embedding";
import { createSearchIndex, parseSearchQuery, relatedPins, searchPins } from "./search";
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

  it("excludes weak incidental similarity and unrelated .com bookmarks", () => {
    const weakPins = [
      pin({ id: "source", embedding: [1, 0, 0] }),
      pin({ id: "weak-hash", embedding: [0.15, 0.98, 0] }),
      pin({ id: "strong-hash", embedding: [0.6, 0.8, 0] }),
      pin({ id: "sem-source", embedding: [1, 0, 0], embeddingModel: SEMANTIC_MODEL }),
      pin({ id: "sem-weak", embedding: [0.3, 0.95, 0], embeddingModel: SEMANTIC_MODEL }),
      pin({ id: "sem-strong", embedding: [0.65, 0.76, 0], embeddingModel: SEMANTIC_MODEL }),
    ];
    expect(relatedPins(weakPins, "source").map((item) => item.id)).toEqual(["strong-hash"]);
    expect(relatedPins(weakPins, "sem-source").map((item) => item.id)).toEqual(["sem-strong"]);

    const realPins = [
      pin({
        id: "render",
        url: "https://render.com/docs/web-services",
        domain: "render.com",
        title: "Deploy web services on Render",
        description: "Zero-downtime cloud deploys for containers and APIs",
        tags: ["cloud", "deploy"],
      }),
      pin({
        id: "fly",
        url: "https://fly.io/docs/apps/deploy",
        domain: "fly.io",
        title: "Deploy cloud web services on Fly",
        description: "Run containers close to users with zero-downtime deploys",
        tags: ["cloud", "deploy"],
      }),
      pin({
        id: "sourdough",
        url: "https://kingarthurbaking.com/recipes/sourdough",
        domain: "kingarthurbaking.com",
        title: "Country Sourdough Bread Recipe",
        description: "Overnight fermentation with levain and crusty dutch oven bake",
        tags: ["baking", "bread"],
      }),
      pin({
        id: "guitar",
        url: "https://jazzguitar.com/lessons/voicings",
        domain: "jazzguitar.com",
        title: "Drop 2 Jazz Guitar Chord Voicings",
        description: "Voice leading across minor seventh and dominant chords",
        tags: ["music", "guitar"],
      }),
    ].map((item) => ({ ...item, embedding: embedPin(item) }));

    expect(relatedPins(realPins, "render").map((item) => item.id)).toEqual(["fly"]);
    expect(relatedPins(realPins, "sourdough")).toEqual([]);
    expect(relatedPins(realPins, "guitar")).toEqual([]);
  });
});

describe("expanded search fields", () => {
  it("recalls highlights, URL paths, and reader text", () => {
    const pins = [
      pin({ id: "highlight", title: "Misc", selection: "sourdough starter hydration" }),
      pin({
        id: "url",
        title: "Misc",
        url: "https://docs.example.com/guide/kubernetes-deployment",
      }),
      pin({
        id: "reader",
        title: "Misc",
        readerText: "long article about photosynthesis in plants",
      }),
      pin({ id: "unrelated", title: "Misc" }),
    ];
    const index = createSearchIndex(pins);

    expect(searchPins(pins, "sourdough", index).map((item) => item.id)).toContain("highlight");
    expect(searchPins(pins, "kubernetes", index).map((item) => item.id)).toContain("url");
    expect(searchPins(pins, "photosynthesis", index).map((item) => item.id)).toContain("reader");
    expect(searchPins(pins, "sourdough", index).map((item) => item.id)).not.toContain("unrelated");
  });

  it("only indexes the first 6000 characters of reader text", () => {
    const longReader = pin({
      id: "long",
      title: "Misc",
      readerText: `${"filler ".repeat(900)}zebra`,
    });
    expect(searchPins([longReader], "zebra").map((item) => item.id)).toEqual([]);
  });
});

describe("parseSearchQuery", () => {
  it("extracts structured operators and leaves free text", () => {
    const parsed = parseSearchQuery(
      '#design #"dark mode" tag:ui -#spam -tag:ads -#"old stuff" site:github.com -site:medium.com not #archived not site:reddit.com "exact phrase" is:unread is:archived hello world',
    );

    expect(parsed).toEqual({
      includeTags: ["design", "dark mode", "ui"],
      excludeTags: ["spam", "ads", "old stuff", "archived"],
      includeDomains: ["github.com"],
      excludeDomains: ["medium.com", "reddit.com"],
      phrases: ["exact phrase"],
      unread: "yes",
      archived: "yes",
      freeText: "hello world",
    });
  });

  it("parses defaults and read/active flags", () => {
    expect(parseSearchQuery("")).toEqual({
      includeTags: [],
      excludeTags: [],
      includeDomains: [],
      excludeDomains: [],
      phrases: [],
      unread: "any",
      archived: "any",
      freeText: "",
    });
    expect(parseSearchQuery("is:read is:active")).toMatchObject({
      unread: "no",
      archived: "no",
      freeText: "",
    });
    expect(parseSearchQuery("-is:unread not #tag")).toMatchObject({
      unread: "no",
      excludeTags: ["tag"],
      freeText: "",
    });
  });

  it("never throws on weird or unclosed input", () => {
    expect(parseSearchQuery('#"multi word').includeTags).toEqual(["multi word"]);
    expect(() =>
      parseSearchQuery('"unclosed #tag tag: site: is: not - not "" -#'),
    ).not.toThrow();
    expect(parseSearchQuery("not")).toMatchObject({ freeText: "not" });
  });
});

describe("structured search", () => {
  const basePins = () => [
    pin({
      id: "design-unread",
      title: "Alpha",
      tags: ["design"],
      domain: "github.com",
      url: "https://github.com/a",
      createdAt: 1,
      unread: true,
    }),
    pin({
      id: "design-read",
      title: "Beta",
      tags: ["design"],
      domain: "gist.github.com",
      url: "https://gist.github.com/b",
      createdAt: 2,
    }),
    pin({
      id: "notgithub",
      title: "Gamma",
      tags: ["design", "web"],
      domain: "notgithub.com",
      url: "https://notgithub.com/c",
      createdAt: 3,
      unread: true,
    }),
    pin({
      id: "archived",
      title: "Delta",
      tags: ["design"],
      domain: "github.com",
      url: "https://github.com/d",
      createdAt: 4,
      archived: true,
    }),
    pin({
      id: "other",
      title: "Epsilon",
      tags: ["other"],
      domain: "example.com",
      url: "https://example.com/e",
      createdAt: 5,
    }),
  ];

  it("hides archived pins by default and exposes them on request", () => {
    const pins = basePins();
    expect(searchPins(pins, "").map((item) => item.id)).toEqual([
      "other",
      "notgithub",
      "design-read",
      "design-unread",
    ]);
    expect(
      searchPins(pins, "", undefined, 40, { includeArchived: true }).map((item) => item.id),
    ).toEqual(["other", "archived", "notgithub", "design-read", "design-unread"]);
    expect(searchPins(pins, "is:archived").map((item) => item.id)).toEqual(["archived"]);
    expect(
      searchPins(pins, "is:active", undefined, 40, { includeArchived: true }).map(
        (item) => item.id,
      ),
    ).toEqual(["other", "notgithub", "design-read", "design-unread"]);
  });

  it("filters by included and excluded tags", () => {
    const pins = basePins();
    expect(searchPins(pins, "#design").map((item) => item.id)).toEqual([
      "notgithub",
      "design-read",
      "design-unread",
    ]);
    expect(searchPins(pins, "#design -#web").map((item) => item.id)).toEqual([
      "design-read",
      "design-unread",
    ]);
    expect(searchPins(pins, "tag:design not #web").map((item) => item.id)).toEqual([
      "design-read",
      "design-unread",
    ]);
  });

  it("matches site domains on subdomain boundaries", () => {
    const pins = basePins();
    expect(searchPins(pins, "site:github.com").map((item) => item.id)).toEqual([
      "design-read",
      "design-unread",
    ]);
    expect(searchPins(pins, "-site:github.com").map((item) => item.id)).toEqual([
      "other",
      "notgithub",
    ]);
    expect(searchPins(pins, "not site:github.com").map((item) => item.id)).toEqual([
      "other",
      "notgithub",
    ]);
  });

  it("filters by unread state", () => {
    const pins = basePins();
    expect(searchPins(pins, "is:unread").map((item) => item.id)).toEqual([
      "notgithub",
      "design-unread",
    ]);
    expect(searchPins(pins, "is:read").map((item) => item.id)).toEqual(["other", "design-read"]);
    expect(searchPins(pins, "#design is:unread").map((item) => item.id)).toEqual([
      "notgithub",
      "design-unread",
    ]);
  });

  it("matches quoted phrases across all searchable fields", () => {
    const phrasePins = [
      pin({ id: "title", title: "Exact Phrase here", createdAt: 1 }),
      pin({ id: "description", description: "An exact phrase here", createdAt: 2 }),
      pin({ id: "summary", summary: "An exact phrase here", createdAt: 3 }),
      pin({ id: "note", note: "An exact phrase here", createdAt: 4 }),
      pin({ id: "selection", selection: "An exact phrase here", createdAt: 5 }),
      pin({ id: "url", url: "https://example.com/docs/exact phrase", createdAt: 6 }),
      pin({ id: "reader", readerText: "An exact phrase here", createdAt: 7 }),
      pin({ id: "tags", tags: ["exact phrase"], createdAt: 8 }),
      pin({ id: "miss", title: "exact something else", createdAt: 9 }),
    ];

    expect(searchPins(phrasePins, '"exact phrase"').map((item) => item.id)).toEqual([
      "tags",
      "reader",
      "url",
      "selection",
      "note",
      "summary",
      "description",
      "title",
    ]);
  });

  it("combines structured filters with free-text ranking", () => {
    const pins = [
      pin({
        id: "design-banana",
        title: "banana bread",
        tags: ["design"],
        createdAt: 1,
      }),
      pin({
        id: "other-banana",
        title: "banana split",
        tags: ["other"],
        createdAt: 2,
      }),
      pin({ id: "design-plain", title: "plain", tags: ["design"], createdAt: 3 }),
      pin({
        id: "archived-banana",
        title: "banana archived",
        tags: ["design"],
        archived: true,
        createdAt: 4,
      }),
    ];

    expect(searchPins(pins, "#design banana").map((item) => item.id)).toEqual([
      "design-banana",
    ]);
    expect(searchPins(pins, "#design banana is:archived").map((item) => item.id)).toEqual([
      "archived-banana",
    ]);

    const crowded = [
      pin({ id: "tagged", title: "banana", tags: ["fruit"], createdAt: 1 }),
      pin({ id: "untagged", title: "banana banana banana", tags: ["other"], createdAt: 2 }),
    ];
    expect(searchPins(crowded, "#fruit banana").map((item) => item.id)).toEqual(["tagged"]);
  });

  it("matches hyphenated #tag-name queries against space-separated tags without quotes", () => {
    const pins = [
      pin({ id: "multi", title: "Gallery", tags: ["design systems", "dark mode"], createdAt: 2 }),
      pin({ id: "other", title: "Other", tags: ["engineering"], createdAt: 1 }),
    ];

    expect(searchPins(pins, "#design-systems").map((item) => item.id)).toEqual(["multi"]);
    expect(searchPins(pins, "-#dark-mode").map((item) => item.id)).toEqual(["other"]);
  });
});
