import { describe, expect, it } from "vitest";
import { canonicalTag, extractTags, tagCounts } from "./tags";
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
});
