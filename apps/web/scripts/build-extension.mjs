// Builds the downloadable Chrome and Firefox extension zips into
// public/downloads/ pointed at the deployed web app URL. Runs automatically
// before `next build` (always) and `next dev` (when `--if-missing` and zips
// are absent) so production deployments never ship a localhost:3000 extension.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULT_LOCAL_URL = "http://localhost:3000";
const EXTENSION_ID = "ebhabidddfginapikhckdocmpgldjaog";
const FIREFOX_ADDON_ID = "pinboard@thesolenoid.space";

/**
 * Builds Mozilla's self-hosted `update_url` manifest for Firefox.
 *
 * @param {object} input
 * @param {string} input.version
 * @param {string} input.updateLink
 * @param {string} input.sha256Hex
 * @param {string} [input.addonId]
 * @param {string} [input.minVersion]
 */
export const buildFirefoxUpdatesManifest = ({
  version,
  updateLink,
  sha256Hex,
  addonId = FIREFOX_ADDON_ID,
  minVersion = "109.0",
}) => ({
  addons: {
    [addonId]: {
      updates: [
        {
          version,
          update_link: updateLink,
          update_hash: `sha256:${sha256Hex}`,
          applications: {
            gecko: {
              strict_min_version: minVersion,
            },
          },
        },
      ],
    },
  },
});

const parseOrigin = (raw) => {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url.origin;
  } catch {
    return null;
  }
};

export const isLocalOrigin = (raw) => {
  const origin = parseOrigin(raw);
  if (!origin) return false;
  const { hostname } = new URL(origin);
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]" || hostname === "::1";
};

/**
 * Resolves the web origin to bake into the bundled extension zips.
 *
 * Priority:
 * 1. Explicit `WXT_PUBLIC_WEB_URL` (always honored, even if local).
 * 2. First non-local origin among `NEXT_PUBLIC_APP_URL`, `BETTER_AUTH_URL`,
 *    and `RENDER_EXTERNAL_URL` (so a stray localhost value never masks a real
 *    production URL).
 * 3. First valid local origin among those variables, or `http://localhost:3000`.
 *
 * @param {Record<string, string | undefined>} [env]
 */
export const resolveWebUrl = (env = process.env) => {
  const explicit = parseOrigin(env.WXT_PUBLIC_WEB_URL);
  if (explicit) return { url: explicit, source: "WXT_PUBLIC_WEB_URL" };

  const candidates = [
    ["NEXT_PUBLIC_APP_URL", parseOrigin(env.NEXT_PUBLIC_APP_URL)],
    ["BETTER_AUTH_URL", parseOrigin(env.BETTER_AUTH_URL)],
    ["RENDER_EXTERNAL_URL", parseOrigin(env.RENDER_EXTERNAL_URL)],
  ];

  for (const [source, origin] of candidates) {
    if (origin && !isLocalOrigin(origin)) return { url: origin, source };
  }
  for (const [source, origin] of candidates) {
    if (origin) return { url: origin, source };
  }
  return { url: DEFAULT_LOCAL_URL, source: "default" };
};

const copyAtomic = (from, to) => {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  const temp = `${to}.tmp`;
  fs.copyFileSync(from, temp);
  fs.renameSync(temp, to);
};

const writeJsonAtomic = (to, value) => {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  const temp = `${to}.tmp`;
  fs.writeFileSync(temp, `${JSON.stringify(value, null, 2)}\n`);
  fs.renameSync(temp, to);
};

const nonEmptyFile = (file) => fs.existsSync(file) && fs.statSync(file).size > 0;

const run = () => {
  const webRoot = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
  const repoRoot = path.resolve(webRoot, "../..");
  const downloadsDir = path.join(webRoot, "public", "downloads");
  const chromeOut = path.join(downloadsDir, "pond-chrome.zip");
  const firefoxOut = path.join(downloadsDir, "pond-firefox.zip");
  const firefoxXpiOut = path.join(downloadsDir, "pond-firefox.xpi");
  const updatesOut = path.join(downloadsDir, "updates.json");
  const versionOut = path.join(downloadsDir, "version.json");
  const ifMissing = process.argv.includes("--if-missing");

  if (
    ifMissing &&
    nonEmptyFile(chromeOut) &&
    nonEmptyFile(firefoxOut) &&
    nonEmptyFile(firefoxXpiOut) &&
    nonEmptyFile(updatesOut) &&
    nonEmptyFile(versionOut)
  ) {
    return;
  }

  const { url: webUrl, source } = resolveWebUrl(process.env);
  const inProd =
    process.env.NODE_ENV === "production" ||
    process.env.RENDER === "true" ||
    process.env.CI === "true";
  if (inProd && isLocalOrigin(webUrl)) {
    console.warn(
      `[extension] WARNING: no production URL found in WXT_PUBLIC_WEB_URL, NEXT_PUBLIC_APP_URL, BETTER_AUTH_URL, or RENDER_EXTERNAL_URL — bundling extension for ${webUrl}.`,
    );
  }

  const extPkgPath = path.join(repoRoot, "apps", "extension", "package.json");
  const extVersion = JSON.parse(fs.readFileSync(extPkgPath, "utf8")).version;
  const pnpm = process.platform === "win32" ? "pnpm.cmd" : "pnpm";
  const env = { ...process.env, WXT_PUBLIC_WEB_URL: webUrl };
  // Self-hosted zips are loaded unpacked, so they always keep the pinned key.
  delete env.WXT_STORE_BUILD;

  console.log(`[extension] building Chrome & Firefox zips for ${webUrl} (from ${source})`);
  execFileSync(pnpm, ["--filter", "@pinboard/extension", "zip"], {
    cwd: repoRoot,
    env,
    stdio: "inherit",
  });
  execFileSync(pnpm, ["--filter", "@pinboard/extension", "zip:firefox"], {
    cwd: repoRoot,
    env,
    stdio: "inherit",
  });

  const extOutputDir = path.join(repoRoot, "apps", "extension", ".output");
  const chromeBuilt = path.join(extOutputDir, `pinboardextension-${extVersion}-chrome.zip`);
  const firefoxBuilt = path.join(extOutputDir, `pinboardextension-${extVersion}-firefox.zip`);

  copyAtomic(chromeBuilt, chromeOut);
  copyAtomic(firefoxBuilt, firefoxOut);

  const signedXpi = path.join(repoRoot, "apps", "extension", "signed", "pond-firefox.xpi");
  const firefoxXpiSource = nonEmptyFile(signedXpi) ? signedXpi : firefoxBuilt;
  copyAtomic(firefoxXpiSource, firefoxXpiOut);

  const sha256Hex = createHash("sha256").update(fs.readFileSync(firefoxXpiOut)).digest("hex");
  const signedXpiUrl = process.env.FIREFOX_SIGNED_XPI_URL?.trim();
  const updateLink = signedXpiUrl || `${webUrl}/downloads/pond-firefox.xpi`;
  const updates = buildFirefoxUpdatesManifest({
    version: extVersion,
    updateLink,
    sha256Hex,
  });
  writeJsonAtomic(updatesOut, updates);
  writeJsonAtomic(versionOut, {
    version: extVersion,
    webUrl,
    extensionId: EXTENSION_ID,
    chromeUrl: "/downloads/pond-chrome.zip",
    firefoxUrl: "/downloads/pond-firefox.xpi",
    builtAt: Date.now(),
  });

  const kb = (file) => `${(fs.statSync(file).size / 1024).toFixed(1)} kB`;
  console.log(
    `[extension] bundled pond-chrome.zip (${kb(chromeOut)}), pond-firefox.zip (${kb(firefoxOut)}), pond-firefox.xpi (${kb(firefoxXpiOut)}), updates.json & version.json for ${webUrl}`,
  );
};

const isMain =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) run();
