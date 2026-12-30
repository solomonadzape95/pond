import { describe, expect, it } from "vitest";
import { DEFAULT_DOWNLOAD, STORES, storeForBrowser } from "./extension";

describe("STORES", () => {
  it("serves the built Chromium zip for Chrome and Edge", () => {
    for (const id of ["chrome", "edge"] as const) {
      expect(STORES[id].downloadUrl).toBe("/downloads/pond-chrome.zip");
      expect(STORES[id].filename).toBe("pond-chrome.zip");
    }
  });

  it("serves the built Firefox zip for Firefox", () => {
    expect(STORES.firefox.downloadUrl).toBe("/downloads/pond-firefox.zip");
    expect(STORES.firefox.filename).toBe("pond-firefox.zip");
  });

  it("carries a label, store url, and unpacked install hint for every store", () => {
    for (const store of Object.values(STORES)) {
      expect(store.label).toBeTruthy();
      expect(typeof store.url).toBe("string");
      expect(store.installHint).toBeTruthy();
    }
    expect(STORES.chrome.installHint).toContain("chrome://extensions");
    expect(STORES.edge.installHint).toContain("edge://extensions");
    expect(STORES.firefox.installHint).toContain("about:debugging#/runtime/this-firefox");
  });

  it("defaults to the Chromium download when no store matches the browser", () => {
    expect(DEFAULT_DOWNLOAD).toBe(STORES.chrome);
    expect(DEFAULT_DOWNLOAD.downloadUrl).toBe("/downloads/pond-chrome.zip");
  });
});

describe("storeForBrowser", () => {
  const chrome =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
  const edge =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0";
  const firefox =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:133.0) Gecko/20100101 Firefox/133.0";
  const safari =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15";

  it("matches desktop Chrome, Edge, and Firefox", () => {
    expect(storeForBrowser(chrome)).toBe("chrome");
    expect(storeForBrowser(edge)).toBe("edge");
    expect(storeForBrowser(firefox)).toBe("firefox");
  });

  it("returns null for Safari and other unmatched browsers", () => {
    expect(storeForBrowser(safari)).toBeNull();
    expect(storeForBrowser("")).toBeNull();
  });

  it("returns null for mobile browsers", () => {
    const chromeAndroid =
      "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
    const chromeIos =
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.0.0 Mobile/15E148 Safari/604.1";
    const safariIos =
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";

    expect(storeForBrowser(chromeAndroid)).toBeNull();
    expect(storeForBrowser(chromeIos)).toBeNull();
    expect(storeForBrowser(safariIos)).toBeNull();
  });
});
