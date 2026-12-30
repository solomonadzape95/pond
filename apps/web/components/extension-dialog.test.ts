import { isValidElement, type ReactElement, type ReactNode } from "react";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { ExtensionDialog } from "./extension-dialog";
import { GetExtension } from "./get-extension";

// Render components as plain functions so tests can inspect the element tree
// without a DOM. Effects never run and state stays at its initial value.
vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    useState: <T>(initial: T | (() => T)) => [
      typeof initial === "function" ? (initial as () => T)() : initial,
      () => {},
    ],
    useRef: <T>(initial: T) => ({ current: initial }),
    useEffect: () => {},
    useId: () => "test-id",
    useSyncExternalStore: (
      _subscribe: () => void,
      getSnapshot: () => unknown,
      getServerSnapshot?: () => unknown,
    ) => {
      try {
        return getSnapshot();
      } catch {
        return typeof getServerSnapshot === "function" ? getServerSnapshot() : undefined;
      }
    },
  };
});

vi.mock("react-dom", () => ({
  createPortal: (children: ReactNode) => children,
}));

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

const renderPanel = (): ReactElement => {
  const portal = ExtensionDialog({ open: true, onClose: () => {} });
  expect(isValidElement(portal)).toBe(true);
  if (!isValidElement(portal)) throw new Error("Expected a portal element.");
  const panelElement = portal as ReactElement<{ onClose: () => void }>;
  expect(typeof panelElement.type).toBe("function");
  const Panel = panelElement.type as (props: { onClose: () => void }) => ReactElement;
  return Panel(panelElement.props);
};

const detailsFor = (props: { helpDefaultOpen?: boolean }): ReactElement | undefined =>
  collect(GetExtension({ variant: "list", ...props })).find((element) => element.type === "details");

describe("ExtensionDialog", () => {
  beforeAll(() => {
    vi.stubGlobal("document", { body: {} });
  });

  afterAll(() => {
    vi.unstubAllGlobals();
  });

  it("returns null when closed", () => {
    expect(ExtensionDialog({ open: false, onClose: () => {} })).toBeNull();
  });

  it("renders a modal dialog with the expanded extension list", () => {
    const elements = collect(renderPanel());
    const dialog = elements.find((element) => propsOf(element).role === "dialog");

    expect(dialog).toBeDefined();
    if (!dialog) return;
    expect(propsOf(dialog)["aria-modal"]).toBe("true");
    expect(typeof propsOf(dialog)["aria-labelledby"]).toBe("string");

    const getExtension = elements.find((element) => element.type === GetExtension);
    expect(getExtension).toBeDefined();
    if (!getExtension) return;
    expect(propsOf(getExtension)).toMatchObject({ variant: "list", helpDefaultOpen: true });
  });
});

describe("GetExtension", () => {
  it("respects helpDefaultOpen on the install steps", () => {
    const expanded = detailsFor({ helpDefaultOpen: true });
    const collapsed = detailsFor({ helpDefaultOpen: false });
    const byDefault = detailsFor({});
    expect(expanded).toBeDefined();
    if (!expanded || !collapsed || !byDefault) return;

    expect(propsOf(expanded).open).toBe(true);
    expect(propsOf(collapsed).open).toBeUndefined();
    expect(propsOf(byDefault).open).toBeUndefined();
  });
});
