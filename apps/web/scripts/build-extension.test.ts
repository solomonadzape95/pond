import { describe, expect, it } from "vitest";
import {
  buildFirefoxUpdatesManifest,
  isLocalOrigin,
  resolveWebUrl,
} from "./build-extension.mjs";

describe("resolveWebUrl", () => {
  it("honors an explicit WXT_PUBLIC_WEB_URL first and normalizes to origin", () => {
    expect(
      resolveWebUrl({
        WXT_PUBLIC_WEB_URL: "https://custom.pond.app/wall/",
        NEXT_PUBLIC_APP_URL: "https://other.pond.app",
      }),
    ).toEqual({ url: "https://custom.pond.app", source: "WXT_PUBLIC_WEB_URL" });
  });

  it("prefers NEXT_PUBLIC_APP_URL over BETTER_AUTH_URL and RENDER_EXTERNAL_URL", () => {
    expect(
      resolveWebUrl({
        NEXT_PUBLIC_APP_URL: "https://pond.example.com/",
        BETTER_AUTH_URL: "https://auth.example.com",
        RENDER_EXTERNAL_URL: "https://pond.onrender.com",
      }),
    ).toEqual({ url: "https://pond.example.com", source: "NEXT_PUBLIC_APP_URL" });
  });

  it("falls back to BETTER_AUTH_URL then RENDER_EXTERNAL_URL", () => {
    expect(
      resolveWebUrl({
        BETTER_AUTH_URL: "https://pond.thesolenoid.space/",
        RENDER_EXTERNAL_URL: "https://pond.onrender.com",
      }),
    ).toEqual({ url: "https://pond.thesolenoid.space", source: "BETTER_AUTH_URL" });

    expect(
      resolveWebUrl({
        RENDER_EXTERNAL_URL: "https://pond-abc.onrender.com",
      }),
    ).toEqual({ url: "https://pond-abc.onrender.com", source: "RENDER_EXTERNAL_URL" });
  });

  it("prefers a real production URL even if NEXT_PUBLIC_APP_URL was left at localhost", () => {
    expect(
      resolveWebUrl({
        NEXT_PUBLIC_APP_URL: "http://localhost:3000",
        BETTER_AUTH_URL: "https://pond.example.com",
      }),
    ).toEqual({ url: "https://pond.example.com", source: "BETTER_AUTH_URL" });

    expect(
      resolveWebUrl({
        NEXT_PUBLIC_APP_URL: "http://localhost:3000",
        RENDER_EXTERNAL_URL: "https://pond.onrender.com",
      }),
    ).toEqual({ url: "https://pond.onrender.com", source: "RENDER_EXTERNAL_URL" });
  });

  it("ignores empty or malformed URLs and falls back to http://localhost:3000", () => {
    expect(
      resolveWebUrl({
        WXT_PUBLIC_WEB_URL: "   ",
        NEXT_PUBLIC_APP_URL: "not-a-url",
        BETTER_AUTH_URL: "ftp://pond.example.com",
      }),
    ).toEqual({ url: "http://localhost:3000", source: "default" });
  });

  it("still honors an explicit local WXT_PUBLIC_WEB_URL override", () => {
    expect(
      resolveWebUrl({
        WXT_PUBLIC_WEB_URL: "http://localhost:3010",
        RENDER_EXTERNAL_URL: "https://pond.onrender.com",
      }),
    ).toEqual({ url: "http://localhost:3010", source: "WXT_PUBLIC_WEB_URL" });
  });
});

describe("isLocalOrigin", () => {
  it("distinguishes loopback hosts from public domains", () => {
    expect(isLocalOrigin("http://localhost:3000")).toBe(true);
    expect(isLocalOrigin("http://127.0.0.1:4000")).toBe(true);
    expect(isLocalOrigin("https://pond.example.com")).toBe(false);
    expect(isLocalOrigin("https://localhost.example.com")).toBe(false);
  });
});

describe("buildFirefoxUpdatesManifest", () => {
  it("builds Mozilla's self-hosted update manifest with defaults", () => {
    expect(
      buildFirefoxUpdatesManifest({
        version: "0.2.0",
        updateLink: "https://pond.example.com/downloads/pond-firefox.xpi",
        sha256Hex: "abc123",
      }),
    ).toEqual({
      addons: {
        "pinboard@thesolenoid.space": {
          updates: [
            {
              version: "0.2.0",
              update_link: "https://pond.example.com/downloads/pond-firefox.xpi",
              update_hash: "sha256:abc123",
              applications: {
                gecko: {
                  strict_min_version: "109.0",
                },
              },
            },
          ],
        },
      },
    });
  });

  it("supports a custom addon id and minimum Firefox version", () => {
    const manifest = buildFirefoxUpdatesManifest({
      version: "1.2.3",
      updateLink: "https://cdn.example.com/pond.xpi",
      sha256Hex: "deadbeef",
      addonId: "pond@example.com",
      minVersion: "115.0",
    });
    expect(manifest.addons["pond@example.com"]?.updates[0]).toMatchObject({
      version: "1.2.3",
      update_link: "https://cdn.example.com/pond.xpi",
      update_hash: "sha256:deadbeef",
      applications: { gecko: { strict_min_version: "115.0" } },
    });
  });
});
