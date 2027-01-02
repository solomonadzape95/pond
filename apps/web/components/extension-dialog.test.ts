import { isValidElement, type ReactElement, type ReactNode } from "react";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ExtensionDialog } from "./extension-dialog";
import { GetExtension } from "./get-extension";

const bridgeState = vi.hoisted(() => ({
  value: {
    installed: null as boolean | null,
    installedVersion: null as string | null,
    latestVersion: null as string | null,
    updateAvailable: false,
  },
}));

vi.mock("@/lib/client/extension", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/client/extension")>();
  return {
    ...actual,
    useExtensionBridge: () => bridgeState.value,
  };
});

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

const textOf = (node: ReactNode): string => {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (!isValidElement(node)) return "";
  return textOf(propsOf(node).children as ReactNode);
};

const classNameOf = (element: ReactElement): string =>
  typeof propsOf(element).className === "string" ? String(propsOf(element).className) : "";

const storeLinks = (elements: ReactElement[]): ReactElement[] =>
  elements.filter(
    (element) => element.type === "a" && classNameOf(element) === "get-extension__store",
  );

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

describe("GetExtension with a detected extension", () => {
  beforeEach(() => {
    bridgeState.value = {
      installed: null,
      installedVersion: null,
      latestVersion: null,
      updateAvailable: false,
    };
  });

  it("keeps download links and the updater visible when the extension is current", () => {
    bridgeState.value = {
      installed: true,
      installedVersion: "0.2.0",
      latestVersion: "0.2.0",
      updateAvailable: false,
    };
    const elements = collect(GetExtension({ variant: "list" }));

    expect(storeLinks(elements)).toHaveLength(3);
    const updater = elements.find((element) => classNameOf(element) === "get-extension__updater");
    expect(updater).toBeDefined();
    const updaterCode = elements.find((element) => element.type === "code");
    expect(updaterCode).toBeDefined();
    expect(textOf(updaterCode)).toContain("/api/extension/update.sh");

    const done = elements.find((element) => classNameOf(element) === "get-extension__done");
    expect(done).toBeDefined();
    expect(textOf(done)).toBe("Extension v0.2.0 is installed in this browser.");

    const details = elements.find((element) => element.type === "details");
    expect(details).toBeDefined();
    expect(propsOf(details ?? ({} as ReactElement)).open).toBeUndefined();
    const summary = elements.find((element) => element.type === "summary");
    expect(textOf(summary)).toBe("reinstall or install on another browser");
  });

  it("shows an update banner and opens the updater when an update is available", () => {
    bridgeState.value = {
      installed: true,
      installedVersion: "0.1.0",
      latestVersion: "0.2.0",
      updateAvailable: true,
    };
    const elements = collect(GetExtension({ variant: "list" }));

    const notice = elements.find((element) =>
      classNameOf(element).split(" ").includes("get-extension__notice--update"),
    );
    expect(notice).toBeDefined();
    expect(classNameOf(notice ?? ({} as ReactElement))).toContain("get-extension__notice");
    expect(textOf(notice)).toContain("Extension v0.1.0 installed — v0.2.0 is available.");
    expect(textOf(notice)).toContain("v0.1.0");

    expect(storeLinks(elements)).toHaveLength(3);
    const updater = elements.find((element) => classNameOf(element) === "get-extension__updater");
    expect(updater).toBeDefined();

    const details = elements.find((element) => element.type === "details");
    expect(details).toBeDefined();
    expect(propsOf(details ?? ({} as ReactElement)).open).toBe(true);
    const summary = elements.find((element) => element.type === "summary");
    expect(textOf(summary)).toBe("how to update");
  });

  it("uses the older-version banner when the installed version is unknown", () => {
    bridgeState.value = {
      installed: true,
      installedVersion: null,
      latestVersion: "0.2.0",
      updateAvailable: true,
    };
    const elements = collect(GetExtension({ variant: "list" }));
    const notice = elements.find((element) =>
      classNameOf(element).split(" ").includes("get-extension__notice--update"),
    );
    expect(textOf(notice)).toContain(
      "An older extension version is installed — v0.2.0 is available.",
    );
  });

  it("hides the button call to action when current and offers an update when outdated", () => {
    bridgeState.value = {
      installed: true,
      installedVersion: "0.2.0",
      latestVersion: "0.2.0",
      updateAvailable: false,
    };
    expect(GetExtension({ variant: "button" })).toBeNull();

    bridgeState.value = {
      installed: true,
      installedVersion: "0.1.0",
      latestVersion: "0.2.0",
      updateAvailable: true,
    };
    const elements = collect(GetExtension({ variant: "button" }));
    const link = elements.find((element) => element.type === "a");
    expect(link).toBeDefined();
    expect(textOf(link)).toBe("update extension · v0.2.0");
  });
});
