import { isValidElement, type ReactElement } from "react";
import { describe, expect, it, vi } from "vitest";
import {
  consumeCommaDraft,
  mergeTagTokens,
  normalizeTagToken,
  splitTagTokens,
  TagInput,
} from "./tag-input";

// Render TagInput as a plain function so the test can inspect the element tree
// without a DOM. Hooks are the only React state the component touches.
vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    useState: <T>(initial: T | (() => T)) => [
      typeof initial === "function" ? (initial as () => T)() : initial,
      () => {},
    ],
    useRef: <T>(initial: T) => ({ current: initial }),
  };
});

describe("normalizeTagToken", () => {
  it("trims, lowercases, and collapses internal whitespace", () => {
    expect(normalizeTagToken("  Read   Later  ")).toBe("read later");
  });

  it("strips leading hash characters", () => {
    expect(normalizeTagToken("#Design")).toBe("design");
    expect(normalizeTagToken("###ui")).toBe("ui");
    expect(normalizeTagToken("  ##  Deep   Work ")).toBe("deep work");
  });

  it("rejects empty and hash-only tokens", () => {
    expect(normalizeTagToken("")).toBe("");
    expect(normalizeTagToken("   ")).toBe("");
    expect(normalizeTagToken("#")).toBe("");
    expect(normalizeTagToken("###")).toBe("");
  });
});

describe("splitTagTokens", () => {
  it("splits on commas and normalizes each token", () => {
    expect(splitTagTokens("Design, #Reading ,  LATER")).toEqual([
      "design",
      "reading",
      "later",
    ]);
  });

  it("deduplicates while preserving order", () => {
    expect(splitTagTokens("design, ui, Design, #ui, later")).toEqual([
      "design",
      "ui",
      "later",
    ]);
  });

  it("ignores empty segments and whitespace", () => {
    expect(splitTagTokens(",, design ,,  ,")).toEqual(["design"]);
    expect(splitTagTokens("   ")).toEqual([]);
  });
});

describe("mergeTagTokens", () => {
  it("deduplicates against existing tags while preserving order", () => {
    expect(mergeTagTokens(["design", "reading"], ["Reading", "later", "ui"])).toEqual([
      "design",
      "reading",
      "later",
      "ui",
    ]);
  });

  it("respects maxTags", () => {
    expect(mergeTagTokens(["design"], ["ui", "later", "reading"], 2)).toEqual([
      "design",
      "ui",
    ]);
    expect(mergeTagTokens(["design", "ui"], ["later"], 2)).toEqual(["design", "ui"]);
    expect(mergeTagTokens([], ["design"], 0)).toEqual([]);
  });
});

describe("consumeCommaDraft", () => {
  it("leaves draft and tags intact when there is no comma", () => {
    expect(consumeCommaDraft(["design"], "rea")).toEqual({
      tags: ["design"],
      draft: "rea",
    });
  });

  it("commits a single comma-terminated token and clears the draft", () => {
    expect(consumeCommaDraft([], "design, ")).toEqual({
      tags: ["design"],
      draft: "",
    });
  });

  it("commits every token before the last comma and keeps the trailing segment", () => {
    expect(consumeCommaDraft([], "design, ui, next")).toEqual({
      tags: ["design", "ui"],
      draft: " next",
    });
  });

  it("ignores duplicate tokens", () => {
    expect(consumeCommaDraft(["design"], "Design, ui, ")).toEqual({
      tags: ["design", "ui"],
      draft: "",
    });
  });

  it("respects maxTags while committing", () => {
    expect(consumeCommaDraft(["design"], "ui, later, next", 2)).toEqual({
      tags: ["design", "ui"],
      draft: " next",
    });
  });
});

describe("TagInput element structure", () => {
  const childrenFor = (value: string[]) => {
    const tree = TagInput({ value, onChange: () => {} });
    const root = tree as unknown as ReactElement<{ children: unknown }>;
    const children = root.props.children;
    expect(Array.isArray(children)).toBe(true);
    return children as unknown[];
  };

  it("keeps chips in one array slot and the input at a stable sibling index", () => {
    for (const value of [[], ["design"], ["design", "ui", "later"]]) {
      const children = childrenFor(value);

      expect(children).toHaveLength(2);
      expect(Array.isArray(children[0])).toBe(true);
      expect(children[0]).toHaveLength(value.length);

      const input = children[1];
      expect(isValidElement(input)).toBe(true);
      if (!isValidElement(input)) continue;
      expect(input.type).toBe("input");
      expect(input.key).toBe("tag-input-field");
    }
  });
});
