import fs from "node:fs";
import path from "node:path";
import { json, options } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const EXTENSION_ID = "ebhabidddfginapikhckdocmpgldjaog";

const firstExisting = (candidates: string[]): string | null => {
  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate)) return candidate;
    } catch {
      // Try the next candidate.
    }
  }
  return null;
};

const readVersion = (): string => {
  const cwd = process.cwd();
  const versionJson = firstExisting([
    path.join(/* turbopackIgnore: true */ cwd, "public", "downloads", "version.json"),
    path.join(/* turbopackIgnore: true */ cwd, "apps", "web", "public", "downloads", "version.json"),
  ]);
  if (versionJson) {
    try {
      const parsed = JSON.parse(fs.readFileSync(versionJson, "utf8")) as { version?: unknown };
      if (typeof parsed.version === "string" && parsed.version.trim()) {
        return parsed.version.trim();
      }
    } catch {
      // Fall through to the package fallback.
    }
  }

  const extensionPackage = firstExisting([
    path.join(/* turbopackIgnore: true */ cwd, "..", "extension", "package.json"),
    path.join(/* turbopackIgnore: true */ cwd, "apps", "extension", "package.json"),
  ]);
  if (extensionPackage) {
    try {
      const parsed = JSON.parse(fs.readFileSync(extensionPackage, "utf8")) as {
        version?: unknown;
      };
      if (typeof parsed.version === "string" && parsed.version.trim()) {
        return parsed.version.trim();
      }
    } catch {
      // Fall through to the static fallback.
    }
  }
  return "0.0.0";
};

export const GET = () =>
  json(
    {
      version: readVersion(),
      extensionId: EXTENSION_ID,
      chromeUrl: "/downloads/pond-chrome.zip",
      firefoxUrl: "/downloads/pond-firefox.xpi",
      updaterSh: "/api/extension/update.sh",
      updaterPs1: "/api/extension/update.ps1",
    },
    { headers: { "cache-control": "no-store" } },
  );

export const OPTIONS = () => options();
