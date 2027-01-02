import { isValidElement, type ReactElement, type ReactNode } from "react";
import type { Pin } from "@pinboard/core";
import { describe, expect, it, vi } from "vitest";
import { DropCard } from "./drop-card";
import { SiteFavicon } from "./site-favicon";

// Render components as plain functions so tests can inspect the element tree
// without a DOM. Hooks are limited to the state/memo used by SiteFavicon.
vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    useState: <T>(initial: T | (() => T)) => [
      typeof initial === "function" ? (initial as () => T)() : initial,
      () => {},
    ],
    useMemo: <T>(factory: () => T) => factory(),
  };
});

const propsOf = (element: ReactElement): Record<string, unknown> =>
  element.props as Record<string, unknown>;

const walk = (node: ReactNode, visit: (element: ReactElement) => void): void => {
  if (Array.isArray(node)) {
    for (const child of node) walk(child, visit);
    return;
  }
  if (!isValidElement(node)) return;
  visit(node);
  const children = propsOf(node).children as ReactNode;
  if (children !== undefined) walk(children, visit);
};

const collect = (node: ReactNode): ReactElement[] => {
  const elements: ReactElement[] = [];
  walk(node, (element) => elements.push(element));
  return elements;
};

const textOf = (node: ReactNode): string => {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (!isValidElement(node)) return "";
  return textOf(propsOf(node).children as ReactNode);
};

const makePin = (overrides: Partial<Pin> = {}): Pin => ({
  id: "pin-1",
  url: "https://example.com/calm-interfaces",
  urlCanonical: "https://example.com/calm-interfaces",
  domain: "example.com",
  title: "Calm interfaces",
  description: "",
  summary: "",
  tags: [],
  status: "ready",
  createdAt: 1,
  updatedAt: 1,
  ...overrides,
});

describe("DropCard", () => {
  it("renders no cover thumbnail even when pin.image is populated", () => {
    const pin = makePin({
      image: "https://cdn.example.com/cover.jpg",
      favicon: "https://example.com/favicon.ico",
    });
    const root = DropCard({ pin, onOpen: () => {}, variant: "grid" });
    const elements = collect(root);

    expect(elements.filter((element) => element.type === "img")).toHaveLength(0);
    expect(textOf(root)).not.toContain("cover.jpg");

    const favicon = elements.find((element) => element.type === SiteFavicon);
    expect(favicon).toBeDefined();
    if (favicon) {
      expect(propsOf(favicon).domain).toBe("example.com");
      expect(propsOf(favicon).favicon).toBe("https://example.com/favicon.ico");
    }
  });

  it("renders favicon, title, domain, flags, and at most three tags with an overflow count", () => {
    const onOpen = vi.fn();
    const pin = makePin({
      favicon: "https://example.com/favicon.ico",
      tags: ["design", "code", "reading", "later"],
      unread: true,
      archived: true,
    });
    const root = DropCard({ pin, onOpen, variant: "grid" });
    const elements = collect(root);
    const text = textOf(root);

    expect(elements.some((element) => element.type === SiteFavicon)).toBe(true);
    expect(text).toContain("Calm interfaces");
    expect(text).toContain("example.com");
    expect(text).toContain("· unread");
    expect(text).toContain("· archived");
    expect(text).toContain("↗");

    expect(text).toContain("#design");
    expect(text).toContain("#code");
    expect(text).toContain("#reading");
    expect(text).toContain("+1");
    expect(text).not.toContain("#later");

    const button = elements.find((element) => element.type === "button");
    expect(button).toBeDefined();
    if (button) {
      (propsOf(button).onClick as () => void)();
    }
    expect(onOpen).toHaveBeenCalledWith(pin);
  });

  it("keeps the mini variant compact with no tags or footer arrow", () => {
    const pin = makePin({
      tags: ["design", "code"],
      unread: true,
      archived: true,
    });
    const root = DropCard({ pin, onOpen: () => {}, variant: "mini" });
    const text = textOf(root);

    expect(text).toContain("Calm interfaces");
    expect(text).toContain("example.com");
    expect(text).not.toContain("#design");
    expect(text).not.toContain("#code");
    expect(text).not.toContain("↗");
    expect(text).not.toContain("· unread");
    expect(text).not.toContain("· archived");
    expect(collect(root).some((element) => element.type === "img")).toBe(false);
  });
});
