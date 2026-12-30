import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SavedBundle } from "@pinboard/core";
import {
  getAutoTagRules,
  getBundles,
  removeBundle,
  saveBundle,
  setAutoTagRules,
  setBundles,
  useAutoTagRules,
  useBundles,
} from "./user-prefs";

type Listener = (event: StorageEvent | Event) => void;

class FakeWindow {
  readonly store = new Map<string, string>();
  readonly listeners = new Map<string, Set<Listener>>();
  readonly dispatched: string[] = [];
  readonly localStorage = {
    getItem: (key: string): string | null => this.store.get(key) ?? null,
    setItem: (key: string, value: string): void => {
      this.store.set(key, String(value));
    },
  };

  addEventListener(type: string, listener: Listener): void {
    const set = this.listeners.get(type) ?? new Set<Listener>();
    set.add(listener);
    this.listeners.set(type, set);
  }

  removeEventListener(type: string, listener: Listener): void {
    this.listeners.get(type)?.delete(listener);
  }

  dispatchEvent(event: Event): boolean {
    this.dispatched.push(event.type);
    for (const listener of this.listeners.get(event.type) ?? []) listener(event);
    return true;
  }
}

const bundle = (id: string, name = id): SavedBundle => ({
  id,
  name,
  query: "",
  anyTags: [],
  allTags: [],
  excludedTags: [],
  unread: "all",
  archived: "all",
  order: 0,
  createdAt: 1,
});

let fake: FakeWindow;

beforeEach(() => {
  fake = new FakeWindow();
  vi.stubGlobal("window", fake);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("auto-tag rules preference", () => {
  it("defaults to an empty string", () => {
    expect(getAutoTagRules()).toBe("");
  });

  it("persists rules under pinboard.autoTagRules and dispatches an event", () => {
    setAutoTagRules("example.com reading\nexample.org news");

    expect(fake.store.get("pinboard.autoTagRules")).toBe(
      "example.com reading\nexample.org news",
    );
    expect(getAutoTagRules()).toBe("example.com reading\nexample.org news");
    expect(fake.dispatched).toContain("pinboard:auto-tag-rules");
  });

  it("overwrites stored rules and supports clearing them", () => {
    setAutoTagRules("a.example one");
    setAutoTagRules("");
    expect(fake.store.get("pinboard.autoTagRules")).toBe("");
    expect(getAutoTagRules()).toBe("");
  });

  it("falls back safely when localStorage is blocked", () => {
    const blocked = {
      localStorage: {
        getItem: () => {
          throw new Error("blocked");
        },
        setItem: () => {
          throw new Error("blocked");
        },
      },
      dispatchEvent: () => true,
    };
    vi.stubGlobal("window", blocked);

    expect(getAutoTagRules()).toBe("");
    expect(() => setAutoTagRules("example.com tag")).not.toThrow();
  });

  it("returns an empty string without a window", () => {
    vi.unstubAllGlobals();
    expect(getAutoTagRules()).toBe("");
  });

  it("exports a hook", () => {
    expect(typeof useAutoTagRules).toBe("function");
  });
});

describe("bundles preference", () => {
  it("defaults to an empty list when nothing is stored", () => {
    expect(getBundles()).toEqual([]);
  });

  it("persists bundles under pinboard.bundles and reads them back", () => {
    const items = [
      bundle("a", "reading"),
      { ...bundle("b", "design"), unread: "yes" as const, order: 1 },
    ];
    setBundles(items);

    expect(JSON.parse(fake.store.get("pinboard.bundles") ?? "[]")).toEqual(items);
    expect(getBundles()).toEqual(items);
    expect(fake.dispatched).toContain("pinboard:bundles");
  });

  it("returns [] for invalid JSON, non-arrays, and empty values", () => {
    fake.store.set("pinboard.bundles", "{not json");
    expect(getBundles()).toEqual([]);

    fake.store.set("pinboard.bundles", JSON.stringify({ id: "a", name: "a" }));
    expect(getBundles()).toEqual([]);

    fake.store.set("pinboard.bundles", "");
    expect(getBundles()).toEqual([]);
  });

  it("skips malformed bundle entries", () => {
    fake.store.set(
      "pinboard.bundles",
      JSON.stringify([
        null,
        "string",
        { name: "missing id" },
        { id: "missing-name" },
        { id: "ok", name: "valid" },
      ]),
    );
    expect(getBundles()).toEqual([{ id: "ok", name: "valid" }]);
  });

  it("returns a stable snapshot while the stored value is unchanged", () => {
    setBundles([bundle("a")]);
    expect(getBundles()).toBe(getBundles());
  });

  it("saveBundle appends new bundles and replaces existing ids", () => {
    setBundles([bundle("a", "first")]);
    const added = saveBundle(bundle("b", "second"));
    expect(added.map((item) => item.id)).toEqual(["a", "b"]);
    expect(getBundles().map((item) => item.id)).toEqual(["a", "b"]);

    const replaced = saveBundle(bundle("a", "renamed"));
    expect(replaced).toHaveLength(2);
    expect(replaced.find((item) => item.id === "a")?.name).toBe("renamed");
    expect(getBundles().find((item) => item.id === "a")?.name).toBe("renamed");
  });

  it("removeBundle deletes only the matching bundle", () => {
    setBundles([bundle("a"), bundle("b"), bundle("c")]);
    fake.dispatched.length = 0;

    const next = removeBundle("b");
    expect(next.map((item) => item.id)).toEqual(["a", "c"]);
    expect(getBundles().map((item) => item.id)).toEqual(["a", "c"]);
    expect(fake.dispatched).toContain("pinboard:bundles");
  });

  it("removeBundle ignores unknown ids without writing", () => {
    setBundles([bundle("a")]);
    fake.dispatched.length = 0;

    const next = removeBundle("missing");
    expect(next.map((item) => item.id)).toEqual(["a"]);
    expect(fake.dispatched).not.toContain("pinboard:bundles");
  });

  it("falls back safely when localStorage is blocked", () => {
    const blocked = {
      localStorage: {
        getItem: () => {
          throw new Error("blocked");
        },
        setItem: () => {
          throw new Error("blocked");
        },
      },
      dispatchEvent: () => true,
    };
    vi.stubGlobal("window", blocked);

    expect(getBundles()).toEqual([]);
    expect(() => setBundles([bundle("a")])).not.toThrow();
    expect(() => saveBundle(bundle("b"))).not.toThrow();
    expect(() => removeBundle("a")).not.toThrow();
  });

  it("returns an empty list without a window", () => {
    vi.unstubAllGlobals();
    expect(getBundles()).toEqual([]);
  });

  it("exports a hook", () => {
    expect(typeof useBundles).toBe("function");
  });
});
