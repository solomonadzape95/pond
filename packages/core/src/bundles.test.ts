import { describe, expect, it } from "vitest";
import {
  bundleFromSearch,
  bundleToSearchQuery,
  createBundle,
  filterPinsByBundle,
  matchesBundle,
  reorderBundles,
  type SavedBundle,
} from "./bundles";

type TestPin = {
  title: string;
  description: string;
  summary: string;
  tags: string[];
  domain: string;
  note?: string;
  url: string;
  selection?: string;
  deleted?: boolean;
  unread?: boolean;
  archived?: boolean;
  readerText?: string;
};

const pin = (overrides: Partial<TestPin> = {}): TestPin => ({
  title: "Example",
  description: "",
  summary: "",
  tags: [],
  domain: "example.com",
  url: "https://example.com/",
  ...overrides,
});

const bundle = (overrides: Partial<SavedBundle> = {}): SavedBundle => ({
  id: "b1",
  name: "Bundle",
  query: "",
  anyTags: [],
  allTags: [],
  excludedTags: [],
  unread: "all",
  archived: "all",
  order: 0,
  createdAt: 1,
  ...overrides,
});

describe("createBundle", () => {
  it("fills defaults, normalizes tags and appends order", () => {
    const existing = [
      bundle({ id: "a", order: 0 }),
      bundle({ id: "b", order: 1 }),
    ];
    const created = createBundle(
      {
        name: "  My Bundle  ",
        anyTags: [" Design ", "design", "WEB"],
        allTags: ["Read"],
        excludedTags: ["Spam"],
      },
      existing,
    );

    expect(created.name).toBe("My Bundle");
    expect(created.id).not.toBe("a");
    expect(created.id).not.toBe("b");
    expect(created.id.length).toBeGreaterThan(0);
    expect(created.query).toBe("");
    expect(created.anyTags).toEqual(["design", "web"]);
    expect(created.allTags).toEqual(["read"]);
    expect(created.excludedTags).toEqual(["spam"]);
    expect(created.unread).toBe("all");
    expect(created.archived).toBe("all");
    expect(created.order).toBe(2);
    expect(typeof created.createdAt).toBe("number");
  });

  it("preserves explicit fields and handles an empty list", () => {
    const created = createBundle(
      {
        name: "",
        query: "  react hooks ",
        unread: "yes",
        archived: "no",
        order: 7,
      },
      [],
    );

    expect(created.id).toBeTruthy();
    expect(created.name).toBe("Untitled bundle");
    expect(created.query).toBe("react hooks");
    expect(created.unread).toBe("yes");
    expect(created.archived).toBe("no");
    expect(created.order).toBe(7);
  });

  it("generates unique ids", () => {
    const existing: SavedBundle[] = [];
    const first = createBundle({ name: "One" }, existing);
    existing.push(first);
    const second = createBundle({ name: "Two" }, existing);
    expect(second.id).not.toBe(first.id);
  });
});

describe("bundleFromSearch", () => {
  it("parses tags, excluded tags, unread/read/archived flags and free text", () => {
    const parsed = bundleFromSearch(
      "Reading",
      'react hooks #design -#spam is:unread is:archived "long read"',
      [],
    );

    expect(parsed.name).toBe("Reading");
    expect(parsed.query).toBe('react hooks "long read"');
    expect(parsed.allTags).toEqual(["design"]);
    expect(parsed.anyTags).toEqual([]);
    expect(parsed.excludedTags).toEqual(["spam"]);
    expect(parsed.unread).toBe("yes");
    expect(parsed.archived).toBe("yes");
    expect(parsed.order).toBe(0);
  });

  it("parses quoted multi-word tags and excluded tags", () => {
    const parsed = bundleFromSearch(
      "Design",
      '#"Web Design" #inspiration -#"dark mode" -#tutorials',
      [],
    );

    expect(parsed.allTags).toEqual(["web design", "inspiration"]);
    expect(parsed.excludedTags).toEqual(["dark mode", "tutorials"]);
  });

  it("maps is:read to unread no and defaults missing flags to all", () => {
    expect(bundleFromSearch("Read", "is:read", []).unread).toBe("no");
    expect(bundleFromSearch("Read", "is:read", []).archived).toBe("all");
    expect(bundleFromSearch("Unread", "is:unread", []).unread).toBe("yes");
  });

  it("deduplicates tags and uses existing bundles for ordering", () => {
    const existing = [bundle({ id: "a", order: 0 })];
    const parsed = bundleFromSearch("Tags", "#Design #design #WEB -#web", existing);

    expect(parsed.allTags).toEqual(["design", "web"]);
    expect(parsed.excludedTags).toEqual(["web"]);
    expect(parsed.order).toBe(1);
    expect(parsed.id).not.toBe("a");
  });

  it("treats empty search as an unfiltered bundle", () => {
    const parsed = bundleFromSearch("Everything", "   ", []);
    expect(parsed.query).toBe("");
    expect(parsed.allTags).toEqual([]);
    expect(parsed.excludedTags).toEqual([]);
    expect(parsed.unread).toBe("all");
    expect(parsed.archived).toBe("all");
  });
});

describe("matchesBundle", () => {
  it("rejects deleted pins regardless of other filters", () => {
    expect(matchesBundle(pin({ deleted: true }), bundle())).toBe(false);
    expect(matchesBundle(pin({ deleted: false }), bundle())).toBe(true);
  });

  it("filters by unread and archived state", () => {
    expect(matchesBundle(pin({ unread: true }), bundle({ unread: "yes" }))).toBe(true);
    expect(matchesBundle(pin({ unread: false }), bundle({ unread: "yes" }))).toBe(false);
    expect(matchesBundle(pin({ unread: false }), bundle({ unread: "no" }))).toBe(true);
    expect(matchesBundle(pin({ unread: true }), bundle({ unread: "no" }))).toBe(false);
    expect(matchesBundle(pin({ unread: true }), bundle({ unread: "all" }))).toBe(true);

    expect(matchesBundle(pin({ archived: true }), bundle({ archived: "yes" }))).toBe(true);
    expect(matchesBundle(pin({ archived: false }), bundle({ archived: "yes" }))).toBe(false);
    expect(matchesBundle(pin({ archived: false }), bundle({ archived: "no" }))).toBe(true);
    expect(matchesBundle(pin({ archived: true }), bundle({ archived: "no" }))).toBe(false);
  });

  it("requires every allTags entry, any one anyTags entry, and no excludedTags", () => {
    const tagged = pin({ tags: ["Design", "Web Design", "Inspiration"] });

    expect(matchesBundle(tagged, bundle({ allTags: ["design", "web design"] }))).toBe(true);
    expect(matchesBundle(tagged, bundle({ allTags: ["design", "missing"] }))).toBe(false);

    expect(matchesBundle(tagged, bundle({ anyTags: ["missing", "inspiration"] }))).toBe(true);
    expect(matchesBundle(tagged, bundle({ anyTags: ["missing", "nope"] }))).toBe(false);
    expect(matchesBundle(tagged, bundle({ anyTags: [] }))).toBe(true);

    expect(matchesBundle(tagged, bundle({ excludedTags: ["inspiration"] }))).toBe(false);
    expect(matchesBundle(tagged, bundle({ excludedTags: ["missing"] }))).toBe(true);
    expect(matchesBundle(tagged, bundle({ excludedTags: ["web design"] }))).toBe(false);
  });

  it("combines tag filters with AND semantics between groups", () => {
    const tagged = pin({ tags: ["design", "inspiration"] });
    expect(
      matchesBundle(
        tagged,
        bundle({
          allTags: ["design"],
          anyTags: ["inspiration", "typography"],
          excludedTags: ["spam"],
        }),
      ),
    ).toBe(true);
    expect(
      matchesBundle(
        tagged,
        bundle({
          allTags: ["design"],
          anyTags: ["inspiration"],
          excludedTags: ["design"],
        }),
      ),
    ).toBe(false);
  });

  it("searches free text across all pin text fields, case-insensitively", () => {
    const filters = [
      pin({ title: "React Hooks Guide" }),
      pin({ description: "all about react hooks" }),
      pin({ summary: "react patterns" }),
      pin({ note: "my react note" }),
      pin({ url: "https://react.dev/learn" }),
      pin({ selection: "highlighted react text" }),
      pin({ domain: "react.dev" }),
      pin({ readerText: "full reader react article" }),
      pin({ tags: ["react"] }),
    ];

    for (const candidate of filters) {
      expect(matchesBundle(candidate, bundle({ query: "REACT" }))).toBe(true);
    }
    expect(matchesBundle(pin({ title: "Vue" }), bundle({ query: "react" }))).toBe(false);
  });

  it("requires every free-text term and supports quoted phrases", () => {
    const candidate = pin({ title: "A long read about react hooks", url: "https://example.com/x" });

    expect(matchesBundle(candidate, bundle({ query: "react hooks" }))).toBe(true);
    expect(matchesBundle(candidate, bundle({ query: "react vue" }))).toBe(false);
    expect(matchesBundle(candidate, bundle({ query: '"long read" hooks' }))).toBe(true);
    expect(matchesBundle(candidate, bundle({ query: '"long vue"' }))).toBe(false);
  });

  it("matches case-insensitively when bundle tags are not normalized", () => {
    const candidate = pin({ tags: ["Design"] });
    expect(matchesBundle(candidate, bundle({ allTags: [" DESIGN "] }))).toBe(true);
  });
});

describe("filterPinsByBundle", () => {
  it("returns matching pins in original order without mutating input", () => {
    const pins = [
      pin({ title: "React one", url: "https://one.example", tags: ["read"], unread: true }),
      pin({ title: "Vue two", url: "https://two.example", tags: ["read"], unread: true }),
      pin({ title: "React three", url: "https://three.example", tags: ["spam"], unread: true }),
      pin({ title: "React four", url: "https://four.example", tags: ["read"], unread: false }),
    ];
    const saved = bundle({ query: "react", allTags: ["read"], excludedTags: ["spam"], unread: "yes" });

    const result = filterPinsByBundle(pins, saved);
    expect(result.map((p) => p.url)).toEqual(["https://one.example"]);
    expect(pins).toHaveLength(4);
  });
});

describe("bundleToSearchQuery", () => {
  it("serializes query, tags, excluded tags and flags", () => {
    const saved = bundle({
      query: "react hooks",
      allTags: ["design", "web design"],
      excludedTags: ["spam", "dark mode"],
      unread: "yes",
      archived: "yes",
    });

    expect(bundleToSearchQuery(saved)).toBe(
      'react hooks #design #"web design" -#spam -#"dark mode" is:unread is:archived',
    );
  });

  it("serializes read, unarchived and anyTags", () => {
    expect(
      bundleToSearchQuery(
        bundle({
          anyTags: ["art", "web design"],
          unread: "no",
          archived: "no",
        }),
      ),
    ).toBe('#art #"web design" is:read -is:archived');
  });

  it("round-trips through bundleFromSearch", () => {
    const original = bundle({
      name: "Reading",
      query: "react hooks",
      allTags: ["design", "web design"],
      excludedTags: ["spam", "dark mode"],
      unread: "yes",
      archived: "no",
    });

    const parsed = bundleFromSearch("Reading", bundleToSearchQuery(original), []);
    expect(parsed.query).toBe(original.query);
    expect(parsed.allTags).toEqual(original.allTags);
    expect(parsed.excludedTags).toEqual(original.excludedTags);
    expect(parsed.unread).toBe(original.unread);
    expect(parsed.archived).toBe(original.archived);
  });
});

describe("reorderBundles", () => {
  const bundles = [
    bundle({ id: "a", order: 0 }),
    bundle({ id: "b", order: 1 }),
    bundle({ id: "c", order: 2 }),
  ];

  it("moves a bundle down and reassigns deterministic order", () => {
    const result = reorderBundles(bundles, "a", 2);
    expect(result.map((b) => b.id)).toEqual(["b", "c", "a"]);
    expect(result.map((b) => b.order)).toEqual([0, 1, 2]);
    expect(bundles.map((b) => b.id)).toEqual(["a", "b", "c"]);
  });

  it("moves a bundle up", () => {
    const result = reorderBundles(bundles, "c", 0);
    expect(result.map((b) => b.id)).toEqual(["c", "a", "b"]);
    expect(result.map((b) => b.order)).toEqual([0, 1, 2]);
  });

  it("clamps out-of-range and non-finite indices", () => {
    expect(reorderBundles(bundles, "a", 99).map((b) => b.id)).toEqual(["b", "c", "a"]);
    expect(reorderBundles(bundles, "c", -5).map((b) => b.id)).toEqual(["c", "a", "b"]);
    expect(reorderBundles(bundles, "b", Number.NaN).map((b) => b.id)).toEqual(["a", "b", "c"]);
  });

  it("returns the input unchanged for an unknown id", () => {
    const result = reorderBundles(bundles, "missing", 0);
    expect(result).toBe(bundles);
  });

  it("is immutable and does not share moved objects", () => {
    const result = reorderBundles(bundles, "b", 0);
    expect(result).not.toBe(bundles);
    expect(result[0]).not.toBe(bundles[1]);
    expect(bundles[1]!.order).toBe(1);
  });
});
