import { describe, expect, it } from "vitest";
import {
  DOC_CATEGORIES,
  DOC_SLUGS,
  DOCS_HOME_SECTIONS,
  DOCS_NAV,
  DOCS_PAGES,
  docToMarkdown,
  getDocBySlug,
  getDocHref,
  getPrevNext,
  searchDocs,
  type DocBlock,
  type DocPage,
} from "./content";

const headingsOf = (doc: DocPage) =>
  doc.blocks.filter(
    (block): block is Extract<DocBlock, { type: "heading" }> => block.type === "heading",
  );

describe("documentation pages", () => {
  it("ships every expected slug in navigation order", () => {
    expect(DOCS_PAGES.map((doc) => doc.slug)).toEqual([
      "quickstart",
      "shortcuts",
      "extension",
      "x-bookmarks",
      "auto-tagging",
      "search",
      "encryption",
      "pairing",
      "self-hosting",
    ]);
    expect(new Set(DOCS_PAGES.map((doc) => doc.slug)).size).toBe(DOCS_PAGES.length);
    expect(DOCS_PAGES.map((doc) => doc.slug)).toEqual([...DOC_SLUGS]);
  });

  it("gives every page a title, summary, category, and content", () => {
    for (const doc of DOCS_PAGES) {
      expect(doc.title.trim().length).toBeGreaterThan(0);
      expect(doc.summary.trim().length).toBeGreaterThan(0);
      expect(DOC_CATEGORIES).toContain(doc.category);
      expect(doc.blocks.length).toBeGreaterThan(4);
      expect(headingsOf(doc).length).toBeGreaterThan(0);
    }
  });

  it("keeps heading ids unique within every page and across all pages", () => {
    const globalIds = new Map<string, string>();
    for (const doc of DOCS_PAGES) {
      const ids = headingsOf(doc).map((heading) => heading.id);
      expect(new Set(ids).size, `duplicate heading id in ${doc.slug}`).toBe(ids.length);
      for (const id of ids) {
        expect(id).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
        expect(globalIds.has(id), `heading id "${id}" reused`).toBe(false);
        globalIds.set(id, doc.slug);
      }
    }
  });

  it("only references real doc pages from content links", () => {
    const slugSet = new Set<string>(DOCS_PAGES.map((doc) => doc.slug));
    const linkPattern = /\[[^\]]+\]\(([^)]+)\)/g;
    for (const doc of DOCS_PAGES) {
      const markdown = docToMarkdown(doc);
      for (const match of markdown.matchAll(linkPattern)) {
        const href = match[1];
        if (!href) continue;
        if (href.startsWith("/docs/")) {
          const slug = href.slice("/docs/".length);
          expect(slugSet.has(slug), `broken link ${href} in ${doc.slug}`).toBe(true);
        }
      }
    }
  });
});

describe("navigation and home sections", () => {
  it("has the expected category groups in order", () => {
    expect(DOCS_NAV.map((group) => group.title)).toEqual([
      "Start",
      "Capture",
      "Find & Organize",
      "Sync & Security",
      "Self-Hosting",
    ]);
    expect(new Set(DOCS_NAV.map((group) => group.id)).size).toBe(DOCS_NAV.length);
  });

  it("resolves every nav href to a real doc page and lists each page once", () => {
    const seen = new Set<string>();
    for (const group of DOCS_NAV) {
      expect(group.items.length).toBeGreaterThan(0);
      for (const item of group.items) {
        const slug = item.href.replace(/^\/docs\//, "");
        const doc = getDocBySlug(slug);
        expect(doc, `nav href ${item.href} has no doc page`).toBeDefined();
        expect(doc?.slug).toBe(item.slug);
        expect(item.href).toBe(getDocHref(item.slug));
        expect(doc?.category).toBe(group.title);
        expect(seen.has(item.slug)).toBe(false);
        seen.add(item.slug);
      }
    }
    expect(seen.size).toBe(DOCS_PAGES.length);
  });

  it("builds a connected two-section home grid whose links resolve", () => {
    expect(DOCS_HOME_SECTIONS.map((section) => section.title)).toEqual([
      "Capture & recall",
      "Sync & self-host",
    ]);
    const sectionIds = new Set<string>();
    const cardIds = new Set<string>();
    for (const section of DOCS_HOME_SECTIONS) {
      expect(sectionIds.has(section.id)).toBe(false);
      sectionIds.add(section.id);
      expect(section.cards).toHaveLength(3);
      for (const card of section.cards) {
        expect(cardIds.has(card.id)).toBe(false);
        cardIds.add(card.id);
        expect(card.description.trim().length).toBeGreaterThan(0);
        expect(card.links.length).toBeGreaterThan(0);
        for (const link of card.links) {
          const doc = getDocBySlug(link.slug);
          expect(doc, `home link ${link.href} has no doc page`).toBeDefined();
          expect(link.href).toBe(getDocHref(link.slug));
          expect(link.href).toBe(`/docs/${link.slug}`);
        }
      }
    }
    const titles = DOCS_HOME_SECTIONS.flatMap((section) =>
      section.cards.map((card) => card.title),
    );
    expect(titles).toEqual(
      expect.arrayContaining(["Encryption & sync", "1-click pairing", "Self-host on Render"]),
    );
  });
});

describe("lookups and prev/next order", () => {
  it("finds pages by slug and returns undefined for unknown slugs", () => {
    expect(getDocBySlug("quickstart")?.title).toBe("Quickstart");
    expect(getDocBySlug("self-hosting")?.title).toBe("Self-hosting");
    expect(getDocBySlug("nope")).toBeUndefined();
    expect(getDocBySlug("")).toBeUndefined();
  });

  it("links pages in the declared order", () => {
    expect(getPrevNext("quickstart")).toEqual({
      prev: null,
      next: expect.objectContaining({ slug: "shortcuts" }),
    });
    expect(getPrevNext("auto-tagging")).toEqual({
      prev: expect.objectContaining({ slug: "x-bookmarks" }),
      next: expect.objectContaining({ slug: "search" }),
    });
    expect(getPrevNext("pairing")).toEqual({
      prev: expect.objectContaining({ slug: "encryption" }),
      next: expect.objectContaining({ slug: "self-hosting" }),
    });
    expect(getPrevNext("self-hosting")).toEqual({
      prev: expect.objectContaining({ slug: "pairing" }),
      next: null,
    });
    expect(getPrevNext("unknown")).toEqual({ prev: null, next: null });
  });
});

describe("docToMarkdown", () => {
  it("exports a titled, readable Markdown document", () => {
    const doc = getDocBySlug("quickstart")!;
    const markdown = docToMarkdown(doc);
    expect(markdown.startsWith("# Quickstart\n\n")).toBe(true);
    expect(markdown).toContain(doc.summary);
    expect(markdown).toContain("\n## Open your pond\n");
    expect(markdown).toContain("> **Your pond lives on this device first**");
    expect(markdown.endsWith("\n")).toBe(true);
  });

  it("renders code fences, tables, lists, and steps", () => {
    const extension = docToMarkdown(getDocBySlug("extension")!);
    expect(extension).toContain("```sh\ncurl -fsSL https://pond.thesolenoid.space/api/extension/update.sh | sh\n```");
    expect(extension).toContain("```powershell\nirm https://pond.thesolenoid.space/api/extension/update.ps1 | iex\n```");

    const search = docToMarkdown(getDocBySlug("search")!);
    expect(search).toContain("| Syntax | Matches | Example |");
    expect(search).toContain("| --- | --- | --- |");
    expect(search).toContain("| `#tag` or `tag:tag` |");
    expect(search).toContain("- **Pond home:**");

    const quickstart = docToMarkdown(getDocBySlug("quickstart")!);
    expect(quickstart).toContain("1. Open [pond home](/).");
  });

  it("includes the key factual details in the right pages", () => {
    const quickstart = docToMarkdown(getDocBySlug("quickstart")!);
    expect(quickstart).toContain("IndexedDB");
    expect(quickstart).toContain("recovery code");

    const shortcuts = docToMarkdown(getDocBySlug("shortcuts")!);
    expect(shortcuts).toContain("`Cmd+Shift+S`");
    expect(shortcuts).toContain("`pd`");
    expect(shortcuts).toContain("`Cmd+K`");

    const extension = docToMarkdown(getDocBySlug("extension")!);
    expect(extension).toContain("update.sh");
    expect(extension).toContain("update.ps1");
    expect(extension).toContain("updates.json");
    expect(extension).toContain("activeTab");

    const xBookmarks = docToMarkdown(getDocBySlug("x-bookmarks")!);
    expect(xBookmarks).toContain("x.com/i/history");
    expect(xBookmarks).toContain("1000");
    expect(xBookmarks).toContain("pbs.twimg.com");

    const autoTagging = docToMarkdown(getDocBySlug("auto-tagging")!);
    expect(autoTagging).toContain("four layers");
    expect(autoTagging).toContain("Clear all tags");
    expect(autoTagging).toContain("Auto-tag rules");

    const search = docToMarkdown(getDocBySlug("search")!);
    expect(search).toContain("MiniLM-L6-v2");
    expect(search).toContain("site:");
    expect(search).toContain("is:archived");

    const encryption = docToMarkdown(getDocBySlug("encryption")!);
    expect(encryption).toContain("AES-256-GCM");
    expect(encryption).toContain("PRF");
    expect(encryption).toContain("recovery code");

    const pairing = docToMarkdown(getDocBySlug("pairing")!);
    expect(pairing).toContain("pond-pair://");
    expect(pairing).toContain("pair this browser’s extension");
    expect(pairing).toContain("QR");

    const selfHosting = docToMarkdown(getDocBySlug("self-hosting")!);
    expect(selfHosting).toContain("render.yaml");
    expect(selfHosting).toContain("DATABASE_PATH");
    expect(selfHosting).toContain("BETTER_AUTH_SECRET");
    expect(selfHosting).toContain("WEBAUTHN_RP_ID");
  });

  it("handles every block type without losing content", () => {
    const doc: DocPage = {
      slug: "quickstart",
      title: "Fixture",
      category: "Start",
      summary: "Summary text.",
      updated: "December 2026",
      blocks: [
        { type: "paragraph", text: "Paragraph." },
        { type: "heading", level: 2, id: "one", text: "One" },
        { type: "heading", level: 3, id: "two", text: "Two" },
        {
          type: "callout",
          variant: "tip",
          title: "Heads up",
          text: "First line.\nSecond line.",
        },
        { type: "code", language: "ts", filename: "x.ts", code: "const a = 1;\nconst b = 2;" },
        {
          type: "table",
          headers: ["A", "B"],
          rows: [
            ["a | pipe", "b"],
            ["c", "d"],
          ],
        },
        { type: "list", items: ["one", "two"] },
        { type: "steps", items: ["first", "second"] },
      ],
    };
    const markdown = docToMarkdown(doc);
    expect(markdown).toContain("### Two");
    expect(markdown).toContain("> **Heads up**\n> First line.\n> Second line.");
    expect(markdown).toContain("```ts\nconst a = 1;\nconst b = 2;\n```");
    expect(markdown).toContain("| A | B |\n| --- | --- |\n| a \\| pipe | b |\n| c | d |");
    expect(markdown).toContain("- one\n- two");
    expect(markdown).toContain("1. first\n2. second");
  });
});

describe("searchDocs", () => {
  it("returns nothing for an empty query", () => {
    expect(searchDocs("")).toEqual([]);
    expect(searchDocs("   ")).toEqual([]);
  });

  it("returns nothing when no page matches every term", () => {
    expect(searchDocs("zzzznotarealterm")).toEqual([]);
    expect(searchDocs("passkey zzzznotarealterm")).toEqual([]);
  });

  it("ranks exact title matches first", () => {
    expect(searchDocs("Search")[0]?.slug).toBe("search");
    expect(searchDocs("auto-tagging")[0]?.slug).toBe("auto-tagging");
    expect(searchDocs("self-hosting")[0]?.slug).toBe("self-hosting");
    expect(searchDocs("x bookmarks")[0]?.slug).toBe("x-bookmarks");
    expect(searchDocs("quickstart")[0]?.slug).toBe("quickstart");
  });

  it("ranks topic matches by relevance", () => {
    expect(searchDocs("passkey")[0]?.slug).toBe("encryption");
    expect(searchDocs("pairing")[0]?.slug).toBe("pairing");
    expect(searchDocs("render.yaml")[0]?.slug).toBe("self-hosting");
    expect(searchDocs("recovery code").map((r) => r.slug)).toEqual(
      expect.arrayContaining(["encryption", "pairing"]),
    );
  });

  it("is case-insensitive and returns sorted, well-formed results", () => {
    const lower = searchDocs("passkey");
    const upper = searchDocs("PASSKEY");
    expect(upper.map((result) => result.slug)).toEqual(lower.map((result) => result.slug));

    const results = searchDocs("recovery");
    expect(results.length).toBeGreaterThan(1);
    for (let index = 1; index < results.length; index += 1) {
      expect(results[index - 1]!.score).toBeGreaterThanOrEqual(results[index]!.score);
    }
    for (const result of results) {
      expect(result.href).toBe(`/docs/${result.slug}`);
      expect(result.description.trim().length).toBeGreaterThan(0);
      expect(result.excerpt.trim().length).toBeGreaterThan(0);
      expect(result.score).toBeGreaterThan(0);
    }
    const encryption = searchDocs("recovery").find((result) => result.slug === "encryption");
    expect(encryption?.matchedHeadings).toContain("The recovery code");
  });

  it("matches terms across headings and body text", () => {
    const results = searchDocs("is:archived");
    expect(results[0]?.slug).toBe("search");
    expect(results.some((result) => result.slug === "search")).toBe(true);
    expect(searchDocs("activeTab")[0]?.slug).toBe("extension");
  });
});
