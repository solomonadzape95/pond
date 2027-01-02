import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as getVersion, OPTIONS as versionOptions } from "./version/route";
import { GET as getUpdateSh } from "./update.sh/route";
import { GET as getUpdatePs1 } from "./update.ps1/route";

const EXTENSION_ID = "ebhabidddfginapikhckdocmpgldjaog";

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_APP_URL", "");
  vi.stubEnv("BETTER_AUTH_URL", "");
  vi.stubEnv("RENDER_EXTERNAL_URL", "");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("GET /api/extension/version", () => {
  it("returns version metadata with no-store caching and CORS", async () => {
    const response = await getVersion();

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("access-control-allow-origin")).toBeTruthy();

    const body = (await response.json()) as Record<string, unknown>;
    expect(typeof body.version).toBe("string");
    expect(body.version).toMatch(/^\d+\.\d+\.\d+/);
    expect(body).toMatchObject({
      extensionId: EXTENSION_ID,
      chromeUrl: "/downloads/pond-chrome.zip",
      firefoxUrl: "/downloads/pond-firefox.xpi",
      updaterSh: "/api/extension/update.sh",
      updaterPs1: "/api/extension/update.ps1",
    });
  });

  it("answers CORS preflight requests", () => {
    const response = versionOptions();
    expect(response.status).toBe(204);
    expect(response.headers.get("access-control-allow-origin")).toBeTruthy();
  });
});

describe("GET /api/extension/update.sh", () => {
  it("serves a self-contained POSIX updater with headers and extension id", async () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://pond.example.com/some/path");

    const response = await getUpdateSh(
      new Request("https://fallback.example/api/extension/update.sh"),
    );
    const body = await response.text();

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/x-shellscript; charset=utf-8");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(body.startsWith("#!/usr/bin/env sh\nset -eu\n")).toBe(true);
    expect(body).toContain('ORIGIN="https://pond.example.com"');
    expect(body).toContain("$ORIGIN/downloads/pond-chrome.zip");
    expect(body).toContain(EXTENSION_ID);
    expect(body).toContain(".pond-extension");
    expect(body).toContain("--dir");
    expect(body).toContain("mktemp -d");
    expect(body).toContain("trap cleanup EXIT");
    expect(body).toContain("curl -fsSL");
    expect(body).toContain("unzip -oq");
    expect(body).toContain("manifest.json");
    expect(body).toContain("extensions.reload -p id=" + EXTENSION_ID);
    expect(body).toContain("chunks");
    expect(body).toContain("assets");
    for (const url of [
      "chrome://extensions",
      "brave://extensions",
      "arc://extensions",
      "edge://extensions",
      "vivaldi://extensions",
    ]) {
      expect(body).toContain(url);
    }
    expect(body).toContain("Load unpacked");
  });

  it("falls back to the request origin and ignores invalid env origins", async () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "ftp://invalid.example");
    vi.stubEnv("BETTER_AUTH_URL", "not a url");

    const response = await getUpdateSh(
      new Request("https://fallback.example/api/extension/update.sh"),
    );
    const body = await response.text();

    expect(body).toContain('ORIGIN="https://fallback.example"');
    expect(body).toContain("$ORIGIN/downloads/pond-chrome.zip");
  });

  it("prefers BETTER_AUTH_URL and RENDER_EXTERNAL_URL in order", async () => {
    vi.stubEnv("BETTER_AUTH_URL", "https://auth.example.com/");
    vi.stubEnv("RENDER_EXTERNAL_URL", "https://render.example.com");

    const authResponse = await getUpdateSh(
      new Request("https://fallback.example/api/extension/update.sh"),
    );
    expect(await authResponse.text()).toContain('ORIGIN="https://auth.example.com"');

    vi.stubEnv("BETTER_AUTH_URL", "");
    const renderResponse = await getUpdateSh(
      new Request("https://fallback.example/api/extension/update.sh"),
    );
    expect(await renderResponse.text()).toContain('ORIGIN="https://render.example.com"');
  });
});

describe("GET /api/extension/update.ps1", () => {
  it("serves a PowerShell updater with headers and browser reload tips", async () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://pond.example.com");

    const response = await getUpdatePs1(
      new Request("https://fallback.example/api/extension/update.ps1"),
    );
    const body = await response.text();

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/plain");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(body).toContain("$ErrorActionPreference = \"Stop\"");
    expect(body).toContain('$Origin = "https://pond.example.com"');
    expect(body).toContain("POND_EXT_DIR");
    expect(body).toContain(".pond-extension");
    expect(body).toContain("Invoke-WebRequest");
    expect(body).toContain("Expand-Archive");
    expect(body).toContain(EXTENSION_ID);
    expect(body).toContain("chrome://extensions");
    expect(body).toContain("edge://extensions");
    expect(body).toContain("brave://extensions");
    expect(body).toContain("Load unpacked");
    expect(body).toContain("manifest.json");
    expect(body).toContain("extensions.reload");
  });
});
