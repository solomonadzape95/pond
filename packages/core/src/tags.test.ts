import { describe, expect, it } from "vitest";
import { canonicalTag, extractTags, suggestTagsFromPond, TAG_REGISTRY, tagCounts } from "./tags";
import { embeddingText, hashedEmbedding } from "./embedding";
import type { Pin } from "./types";

const pin = (overrides: Partial<Pin> = {}): Pin => ({
  id: "1",
  url: "https://dark.design",
  urlCanonical: "https://dark.design/",
  domain: "dark.design",
  title: "Dark Design — curated dark mode websites",
  description: "A gallery of dark themed interfaces, typography and web design inspiration.",
  summary: "",
  tags: [],
  status: "pending",
  createdAt: 1,
  updatedAt: 1,
  ...overrides,
});

describe("tags", () => {
  it("extracts dark mode and web design from dark.design", () => {
    const tags = extractTags(pin());
    expect(tags).toContain("dark mode");
    expect(tags).toContain("web design");
    expect(tags).toContain("inspiration");
  });

  it("canonicalizes aliases", () => {
    expect(canonicalTag("dark theme")).toBe("dark mode");
    expect(canonicalTag("webdev")).toBe("web design");
  });

  it("matches whole words only", () => {
    const tags = extractTags(pin({ title: "Startup fundraising notes", description: "A practical guide for founders.", domain: "example.com", url: "https://example.com" }));
    expect(tags).not.toContain("illustration");
  });

  it("recognises are.na as design inspiration", () => {
    const tags = extractTags(pin({ title: "Are.na", description: "A place to save and connect ideas.", domain: "are.na", url: "https://www.are.na" }));
    expect(tags).toContain("web design");
    expect(tags).toContain("inspiration");
  });

  it("counts tags across pins", () => {
    const counts = tagCounts([pin({ tags: ["web design", "dark mode"] }), pin({ id: "2", tags: ["web design"] })]);
    expect(counts[0]).toEqual({ label: "web design", count: 2 });
  });

  it("has a broad, clean topic registry", () => {
    expect(TAG_REGISTRY.length).toBeGreaterThanOrEqual(95);
    expect(TAG_REGISTRY.length).toBeLessThanOrEqual(110);
    const labels = new Set(TAG_REGISTRY.map((tag) => tag.label));
    expect(labels.size).toBe(TAG_REGISTRY.length);
    for (const label of [
      "react", "nextjs", "typescript", "svg", "databases", "cloud", "security",
      "agents", "machine learning", "voice ai", "hackathon", "founders", "vc",
      "newsletter", "productivity", "library", "framework", "video", "podcast", "food",
    ]) {
      expect(labels.has(label)).toBe(true);
    }
    expect(canonicalTag("frontend")).toBe("frontend");
    expect(canonicalTag("machine learning")).toBe("machine learning");
    expect(canonicalTag("saas")).toBe("saas");
    expect(canonicalTag("video")).toBe("video");
    expect(canonicalTag("newsletter")).toBe("newsletter");
  });

  it("extracts tags for a React SVG animation library", () => {
    const tags = extractTags({
      ...pin({
        title: "Winkfold — React SVG animation library",
        description:
          "A lightweight TypeScript component library for animated SVG graphics and icons in React.",
        domain: "winkfold.dev",
        url: "https://winkfold.dev",
      }),
      keywords: ["react", "svg", "typescript", "animation", "component library"],
      headings: "React components\nSVG animation\nTypeScript API",
      pageType: "softwareApplication",
    });
    expect(tags).toContain("react");
    expect(tags).toContain("svg");
    expect(tags).toContain("typescript");
    expect(tags).toContain("animation");
    expect(tags.length).toBeGreaterThanOrEqual(3);
    expect(tags.length).toBeLessThanOrEqual(6);
  });

  it("extracts tags for a Devpost AI hackathon", () => {
    const tags = extractTags({
      ...pin({
        title: "AI Agents Hackathon 2026 — Build with LLMs",
        description: "Ship an AI agent in 48 hours. Open to builders and founders.",
        domain: "devpost.com",
        url: "https://devpost.com/software/ai-agents-hackathon",
      }),
      keywords: ["AI", "agents", "hackathon"],
      pageType: "article",
    });
    expect(tags).toContain("hackathon");
    expect(tags).toContain("ai");
    expect(tags).toContain("agents");
    expect(tags.length).toBeGreaterThanOrEqual(3);
    expect(tags.length).toBeLessThanOrEqual(6);
  });

  it("extracts tags for a YC founder profile", () => {
    const tags = extractTags({
      ...pin({
        title: "Jane Doe — Founder at Lumen",
        description: "Building an AI copilot for climate hardware teams.",
        domain: "ycombinator.com",
        url: "https://www.ycombinator.com/companies/lumen",
      }),
      pageType: "profile",
    });
    expect(tags).toContain("startups");
    expect(tags).toContain("founders");
    expect(tags).toContain("ai");
    expect(tags).toContain("climate");
    expect(tags.length).toBeGreaterThanOrEqual(3);
    expect(tags.length).toBeLessThanOrEqual(6);
  });

  it("extracts tags for a GitHub repository", () => {
    const tags = extractTags(
      pin({
        title: "acme/winkfold",
        description: "A React SVG library with clean vector components.",
        domain: "github.com",
        url: "https://github.com/acme/winkfold",
      }),
    );
    expect(tags).toContain("open source");
    expect(tags).toContain("dev tools");
    expect(tags).toContain("react");
    expect(tags).toContain("svg");
    expect(tags.length).toBeLessThanOrEqual(6);
  });

  it("extracts tags for a Substack newsletter", () => {
    const tags = extractTags(
      pin({
        title: "The Quiet Loop",
        description: "A weekly newsletter about design systems, writing and building calm software.",
        domain: "quietloop.substack.com",
        url: "https://quietloop.substack.com",
      }),
    );
    expect(tags).toContain("writing");
    expect(tags).toContain("newsletter");
    expect(tags.length).toBeGreaterThanOrEqual(3);
    expect(tags.length).toBeLessThanOrEqual(6);
  });

  it("classifies URL paths such as docs, api, pricing and careers", () => {
    const docs = extractTags(
      pin({
        title: "Acme",
        description: "Endpoint reference and guides.",
        domain: "acme.dev",
        url: "https://acme.dev/docs/api",
      }),
    );
    expect(docs).toContain("documentation");
    expect(docs).toContain("api");

    const pricing = extractTags(
      pin({
        title: "Acme",
        description: "Plans for teams.",
        domain: "acme.dev",
        url: "https://acme.dev/pricing",
      }),
    );
    expect(pricing).toContain("saas");
    expect(pricing).toContain("product");

    const careers = extractTags(
      pin({
        title: "Acme",
        description: "Open roles.",
        domain: "acme.dev",
        url: "https://acme.dev/careers",
      }),
    );
    expect(careers).toContain("careers");
  });

  it("uses keywords, headings and pageType metadata and rejects junk keywords", () => {
    const tags = extractTags({
      ...pin({
        title: "Notes",
        description: "",
        domain: "example.com",
        url: "https://example.com/articles/calm-software",
      }),
      keywords: ["react", "next.js", "design systems", "home", "best"],
      headings: "Server Components and Caching",
      pageType: "Article",
      bodyText: "A long article about privacy and security in modern web applications.",
    });
    expect(tags).toContain("react");
    expect(tags).toContain("nextjs");
    expect(tags).toContain("design systems");
    expect(tags).toContain("writing");
    expect(tags).not.toContain("home");
    expect(tags).not.toContain("best");
    expect(tags.length).toBeLessThanOrEqual(6);
  });

  it("falls back to clean local keyphrases for a bare page", () => {
    const tags = extractTags({
      ...pin({
        title: "Moss & Stone Ceramic Studio",
        description:
          "Handmade pottery and stoneware fired in Lisbon. Small batch ceramics for the home.",
        domain: "mossandstone.example",
        url: "https://mossandstone.example/",
      }),
      headings: "Our ceramics collection",
    });
    expect(tags.length).toBeGreaterThanOrEqual(3);
    expect(tags.length).toBeLessThanOrEqual(6);
    expect(new Set(tags).size).toBe(tags.length);
    expect(tags.some((tag) => tag.includes("ceramic") || tag.includes("pottery") || tag.includes("stoneware"))).toBe(true);
    for (const tag of tags) {
      expect(tag).toBe(tag.toLowerCase());
      expect(tag.trim()).toBe(tag);
      expect(tag.length).toBeGreaterThan(0);
      expect(["home", "our", "the", "and", "website"]).not.toContain(tag);
    }
  });

  it("does not duplicate or overlap fallback phrases with existing tags", () => {
    const tags = extractTags(
      pin({
        title: "React SVG library",
        description: "",
        domain: "example.com",
        url: "https://example.com",
      }),
    );
    expect(tags).toContain("react");
    expect(tags).toContain("svg");
    expect(tags).toContain("library");
    expect(new Set(tags).size).toBe(tags.length);
    expect(tags).not.toContain("react svg");
    expect(tags).not.toContain("svg library");
  });

  it("learns tag suggestions from same-domain pins and semantic neighbors", () => {
    const domainTags = suggestTagsFromPond(
      {
        url: "https://studio.example/work/lamp",
        domain: "studio.example",
        title: "Ceramic lamp",
        description: "Handmade lamp",
        selection: "",
        note: "",
      },
      [
        { domain: "studio.example", tags: ["ceramics", "lighting"], deleted: false },
        { domain: "studio.example", tags: ["ceramics", "craft"], deleted: false },
        { domain: "other.example", tags: ["unrelated"], deleted: false },
      ],
      3,
    );
    expect(domainTags).toContain("ceramics");
    expect(domainTags[0]).toBe("ceramics");
    expect(domainTags).not.toContain("unrelated");
    expect(domainTags.length).toBeLessThanOrEqual(3);

    const semanticTags = suggestTagsFromPond(
      {
        url: "https://example.com/drop",
        domain: "example.com",
        title: "Vector motion",
        description: "Vector animation experiments",
        selection: "",
        note: "",
        embedding: [1, 0, 0, 0, 0, 0, 0, 0],
      },
      [
        { domain: "a.example", tags: ["svg", "animation"], embedding: [0.9, 0.1, 0, 0, 0, 0, 0, 0], deleted: false },
        { domain: "b.example", tags: ["svg", "motion"], embedding: [0.98, 0.2, 0, 0, 0, 0, 0, 0], deleted: false },
        { domain: "c.example", tags: ["unrelated"], embedding: [0, 1, 0, 0, 0, 0, 0, 0], deleted: false },
        { domain: "deleted.example", tags: ["deleted"], embedding: [1, 0, 0, 0, 0, 0, 0, 0], deleted: true },
        { domain: "mismatch.example", tags: ["mismatch"], embedding: [1, 0, 0], deleted: false },
      ],
      3,
    );
    expect(semanticTags).toContain("svg");
    expect(semanticTags).toContain("animation");
    expect(semanticTags).toContain("motion");
    expect(semanticTags).not.toContain("unrelated");
    expect(semanticTags).not.toContain("deleted");
    expect(semanticTags).not.toContain("mismatch");
    expect(semanticTags.length).toBeLessThanOrEqual(3);
  });

  it("computes hash-v1 embeddings when pond candidates lack one", () => {
    const candidate = {
      url: "https://example.com/drop",
      domain: "example.com",
      title: "React SVG animation library",
      description: "Animated SVG components for React",
      selection: "",
      note: "",
    };
    const vector = hashedEmbedding(
      embeddingText({
        title: candidate.title,
        description: candidate.description,
        summary: "",
        tags: [],
        domain: candidate.domain,
        note: candidate.note,
        selection: candidate.selection,
        url: candidate.url,
      }),
    );
    const suggestions = suggestTagsFromPond(candidate, [
      { domain: "other.example", tags: ["svg"], embedding: vector, deleted: false },
      { domain: "another.example", tags: ["svg", "animation"], embedding: vector, deleted: false },
    ]);
    expect(suggestions).toContain("svg");
    expect(suggestions).toContain("animation");
  });
});
