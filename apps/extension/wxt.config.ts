import { defineConfig } from "wxt";

// Deterministic public key for self-hosted unpacked builds, so every Chromium
// load keeps the same extension ID and therefore the same storage.
const UNPACKED_MANIFEST_KEY =
  "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEArZaLmc+OquE5H31vBoEB/5VxYjlSo0MQxcM01kcpVgsuoXZeUpwrKmSnS828wCnxinIZsXhUSM0q6gYVz6uPB8c9EN1v5vp5HfVDbqkUxnoxRelLe3gWm2wTlXoeDSIBUhoKPC/jT7fmcHBG8lLNNmoMaBgP9li6OJ2Ij3MSj1PT+w9FtsgNr1F1UyekIqHl9Rke2XNR7jlAtjwH0e2kV6K3Ayod4q92DC/ht+Zh/3YG/JzYUfASDQTPQ7CVuXWoSXa0o9ZTLg+mlWU5d3kWNI+Nyv20Xr6Fm26qYIqmLC1/4DV0Pw9J1g5PEDr06YH+7khbJ+0zTOt9bEsEZQCJ4QIDAQAB";

// Self-hosted Firefox builds can point Gecko at our own updates.json. Skip
// this for local dev and when AMO hosts the build (AMO manages updates itself).
const firefoxUpdateUrl = (): string | null => {
  if (process.env.WXT_AMO_LISTED === "1") return null;
  const raw = process.env.WXT_PUBLIC_WEB_URL?.trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:") return null;
    if (
      url.hostname === "localhost" ||
      url.hostname === "127.0.0.1" ||
      url.hostname === "::1" ||
      url.hostname === "[::1]"
    ) {
      return null;
    }
    return `${url.origin}/downloads/updates.json`;
  } catch {
    return null;
  }
};

export default defineConfig({
  modules: ["@wxt-dev/module-react"],
  manifest: ({ browser }) => ({
    name: "pond",
    description:
      "A quiet pond for the drops you want to keep. Save once, tag automatically, and find it again by meaning.",
    ...(browser !== "firefox" && process.env.WXT_STORE_BUILD !== "1"
      ? { key: UNPACKED_MANIFEST_KEY }
      : {}),
    permissions: [
      "activeTab",
      "scripting",
      "storage",
      "unlimitedStorage",
      "contextMenus",
      "alarms",
    ],
    ...(browser !== "firefox" ? { minimum_chrome_version: "116" } : {}),
    action: {
      default_title: "drop into the pond",
    },
    omnibox: {
      keyword: "pd",
    },
    commands: {
      "save-page": {
        suggested_key: {
          default: "Ctrl+Shift+S",
          mac: "Command+Shift+S",
        },
        description: "Drop the current page into your pond",
      },
    },
    ...(browser === "firefox"
      ? {
          browser_specific_settings: {
            gecko: {
              id: "pinboard@thesolenoid.space",
              strict_min_version: "109.0",
              ...(firefoxUpdateUrl() ? { update_url: firefoxUpdateUrl() } : {}),
              data_collection_permissions: {
                required: ["browsingActivity"],
              },
            },
          },
        }
      : {}),
  }),
});
