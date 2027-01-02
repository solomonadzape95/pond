import { readFileSync } from "node:fs";
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DocsShell } from "./docs-shell";

const reactState = vi.hoisted(() => ({
  useStateCalls: 0,
  overrides: new Map<number, unknown>(),
}));

const themeState = vi.hoisted(() => ({
  setTheme: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  usePathname: () => "/docs",
  useRouter: () => ({ push: () => {} }),
}));

vi.mock("next/link", () => ({
  default: (props: Record<string, unknown>) => props,
}));

vi.mock("@/lib/client/theme", () => ({
  setTheme: themeState.setTheme,
  useTheme: () => "dark",
}));

// Render components as plain functions so tests can inspect the element tree
// without a DOM. Effects never run and state can be overridden per test.
vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    useState: <T,>(initial: T | (() => T)) => {
      const index = reactState.useStateCalls++;
      const value = reactState.overrides.has(index)
        ? (reactState.overrides.get(index) as T)
        : typeof initial === "function"
          ? (initial as () => T)()
          : initial;
      return [value, () => {}] as const;
    },
    useCallback: <T,>(fn: T) => fn,
    useEffect: () => {},
    useMemo: <T,>(factory: () => T) => factory(),
    useRef: <T,>(initial: T) => ({ current: initial }),
  };
});

const propsOf = (element: ReactElement): Record<string, unknown> =>
  element.props as Record<string, unknown>;

const classNameOf = (element: ReactElement): string =>
  typeof propsOf(element).className === "string" ? String(propsOf(element).className) : "";

const hasClass = (element: ReactElement, className: string): boolean =>
  classNameOf(element).split(/\s+/).includes(className);

const textOf = (node: ReactNode): string => {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (!isValidElement(node)) return "";
  return textOf(propsOf(node).children as ReactNode);
};

type WalkEntry = { element: ReactElement; parent: ReactElement | null };

const walk = (
  node: ReactNode,
  visit: (entry: WalkEntry) => void,
  parent: ReactElement | null = null,
): void => {
  if (Array.isArray(node)) {
    for (const child of node) walk(child, visit, parent);
    return;
  }
  if (!isValidElement(node)) return;
  visit({ element: node, parent });
  const children = propsOf(node).children as ReactNode;
  if (children !== undefined) walk(children, visit, node);
};

const collect = (node: ReactNode): WalkEntry[] => {
  const entries: WalkEntry[] = [];
  walk(node, (entry) => entries.push(entry));
  return entries;
};

const renderShell = (options?: { sidebarCollapsed?: boolean }): ReactElement => {
  reactState.useStateCalls = 0;
  reactState.overrides = new Map();
  if (options?.sidebarCollapsed) reactState.overrides.set(0, true);
  return DocsShell({ children: null }) as unknown as ReactElement;
};

const css = readFileSync(new URL("../../app/docs/docs.css", import.meta.url), "utf8");
const shellSource = readFileSync(new URL("./docs-shell.tsx", import.meta.url), "utf8");

const blockFor = (source: string, selector: string): string => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = new RegExp(`${escaped}\\s*\\{`).exec(source);
  if (!match) throw new Error(`Missing CSS block for ${selector}`);
  const openIndex = match.index + match[0].length - 1;
  const start = openIndex + 1;
  let depth = 0;
  for (let index = openIndex; index < source.length; index += 1) {
    const char = source[index];
    if (char === "{") depth += 1;
    if (char === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(start, index);
    }
  }
  throw new Error(`Unclosed CSS block for ${selector}`);
};

describe("DocsShell footer removal", () => {
  it("renders no footer or footer-classed elements", () => {
    const entries = collect(renderShell());
    expect(entries.some(({ element }) => element.type === "footer")).toBe(false);
    expect(entries.some(({ element }) => classNameOf(element).includes("docs-footer"))).toBe(
      false,
    );
  });

  it("has no footer markup or footer CSS left in the source", () => {
    expect(shellSource).not.toContain("docs-footer");
    expect(css).not.toContain("docs-footer");
    expect(css).not.toContain("--docs-footer-h");
  });
});

describe("DocsShell topbar theme toggle", () => {
  beforeEach(() => {
    themeState.setTheme.mockClear();
  });

  it("places the theme toggle inside .docs-topbar-right before Open pond", () => {
    const entries = collect(renderShell());
    const topbarRightEntry = entries.find(({ element }) =>
      hasClass(element, "docs-topbar-right"),
    );
    expect(topbarRightEntry).toBeDefined();
    if (!topbarRightEntry) return;

    const topbarRight = topbarRightEntry.element;
    const childEntries = entries.filter(({ parent }) => parent === topbarRight);
    const toggleEntry = childEntries.find(({ element }) =>
      hasClass(element, "docs-theme-toggle"),
    );
    const openPondEntry = childEntries.find(({ element }) =>
      hasClass(element, "docs-open-pond"),
    );

    expect(toggleEntry).toBeDefined();
    expect(openPondEntry).toBeDefined();
    if (!toggleEntry || !openPondEntry) return;
    expect(childEntries.indexOf(toggleEntry)).toBeLessThan(
      childEntries.indexOf(openPondEntry),
    );

    const toggle = toggleEntry.element;
    expect(propsOf(toggle).role).toBe("group");
    expect(propsOf(toggle)["aria-label"]).toBe("Theme");

    const toggleEntries = collect(toggle);
    const buttons = toggleEntries
      .map(({ element }) => element)
      .filter((element) => element.type === "button");
    expect(buttons).toHaveLength(2);

    const light = buttons[0];
    const dark = buttons[1];
    expect(light).toBeDefined();
    expect(dark).toBeDefined();
    if (!light || !dark) return;

    expect(propsOf(light)["aria-label"]).toBe("Light theme");
    expect(propsOf(light).title).toBe("Light theme");
    expect(textOf(light)).toBe("Light");
    expect(propsOf(dark)["aria-label"]).toBe("Dark theme");
    expect(propsOf(dark).title).toBe("Dark theme");
    expect(textOf(dark)).toBe("Dark");

    (propsOf(light).onClick as () => void)();
    expect(themeState.setTheme).toHaveBeenCalledWith("light");
    (propsOf(dark).onClick as () => void)();
    expect(themeState.setTheme).toHaveBeenCalledWith("dark");
  });

  it("styles the topbar toggle and hides its labels on small screens", () => {
    expect(blockFor(css, ".docs-topbar-right")).toContain("gap: 10px;");
    const toggle = blockFor(css, ".docs-theme-toggle");
    expect(toggle).toContain("height: 32px;");
    expect(toggle).toContain("border: 1px solid var(--wall-line);");
    expect(toggle).toContain("border-radius: 0;");

    const mobile = blockFor(css, "@media (max-width: 640px)");
    expect(mobile).toContain(".docs-theme-toggle-label");
    expect(mobile).toContain("display: none;");
  });
});

describe("DocsShell sidebar collapse", () => {
  it("keeps the expanded sidebar navigation outside the toggle logic", () => {
    const entries = collect(renderShell());
    const asideEntry = entries.find(({ element }) => hasClass(element, "docs-sidebar"));
    expect(asideEntry).toBeDefined();
    if (!asideEntry) return;
    expect(hasClass(asideEntry.element, "is-collapsed")).toBe(false);
    expect(propsOf(asideEntry.element)["aria-hidden"]).toBeUndefined();

    const collapseButton = entries.find(({ element }) =>
      hasClass(element, "docs-sidebar-collapse"),
    );
    expect(collapseButton).toBeDefined();
    expect(
      entries.some(
        ({ element }) => hasClass(element, "docs-sidebar-expand-floating"),
      ),
    ).toBe(false);
  });

  it("collapses the aside and renders the expand toggle outside it as a sibling", () => {
    const entries = collect(renderShell({ sidebarCollapsed: true }));
    const bodyEntry = entries.find(({ element }) => hasClass(element, "docs-body"));
    expect(bodyEntry).toBeDefined();
    if (!bodyEntry) return;
    expect(hasClass(bodyEntry.element, "is-sidebar-collapsed")).toBe(true);

    const asideEntry = entries.find(({ element }) => hasClass(element, "docs-sidebar"));
    expect(asideEntry).toBeDefined();
    if (!asideEntry) return;
    const aside = asideEntry.element;
    expect(hasClass(aside, "is-collapsed")).toBe(true);
    expect(propsOf(aside)["aria-hidden"]).toBe("true");

    const asideEntries = entries.filter(
      (entry) => entry !== asideEntry && isDescendant(entry, aside, entries),
    );
    expect(asideEntries).toHaveLength(0);

    const expandEntry = entries.find(({ element }) =>
      hasClass(element, "docs-sidebar-expand-floating"),
    );
    expect(expandEntry).toBeDefined();
    if (!expandEntry) return;
    const expand = expandEntry.element;
    expect(propsOf(expand)["aria-label"]).toBe("Expand sidebar");
    expect(propsOf(expand).title).toBe("Expand sidebar");
    expect(expandEntry.parent).toBe(bodyEntry.element);
    expect(expandEntry.parent).not.toBe(aside);
    expect(isDescendant(expandEntry, aside, entries)).toBe(false);

    const asideButtonsAndLinks = asideEntries.length;
    expect(asideButtonsAndLinks).toBe(0);
  });

  it("removes the collapsed strip and offsets main content away from the floating toggle", () => {
    const sidebar = blockFor(css, ".docs-sidebar");
    expect(sidebar).toContain("height: calc(100vh - var(--docs-topbar-h));");

    const collapsed = blockFor(css, ".docs-sidebar.is-collapsed");
    expect(collapsed).toContain("flex-basis: 0;");
    expect(collapsed).toContain("width: 0;");
    expect(collapsed).toContain("border-right: 0;");
    expect(collapsed).toContain("overflow: hidden;");
    expect(collapsed).toContain("pointer-events: none;");

    const floating = blockFor(css, ".docs-sidebar-expand-floating");
    expect(floating).toContain("position: fixed;");
    expect(floating).toContain("top: calc(var(--docs-topbar-h) + 14px);");
    expect(floating).toContain("left: 14px;");
    expect(floating).toContain("width: 32px;");
    expect(floating).toContain("height: 32px;");
    expect(floating).toContain("border: 1px solid var(--wall-line);");

    const collapsedMain = blockFor(css, ".docs-body.is-sidebar-collapsed .docs-main");
    expect(collapsedMain).toContain("padding-left: 56px;");

    const mobile = blockFor(css, "@media (max-width: 960px)");
    expect(mobile).toMatch(/\.docs-sidebar-expand-floating\s*\{[^}]*display:\s*none;/);
    expect(mobile).toMatch(
      /\.docs-body\.is-sidebar-collapsed \.docs-main\s*\{[^}]*padding-left:\s*0;/,
    );

    expect(css).toContain("max-height: calc(100vh - var(--docs-topbar-h) - 48px);");
  });
});

function isDescendant(
  entry: WalkEntry,
  ancestor: ReactElement,
  allEntries: WalkEntry[],
): boolean {
  let current = entry.parent;
  while (current) {
    if (current === ancestor) return true;
    const parentEntry = allEntries.find((candidate) => candidate.element === current);
    if (!parentEntry) break;
    current = parentEntry.parent;
  }
  return false;
}
