/**
 * The OpenCode display face is cut from six letter shapes: O, P, E, N, C, D.
 * Every other ASCII character maps onto one of those shapes, so a name that
 * uses any other letter would spell something different. Keep the display name
 * inside the face's alphabet.
 */

export const DEFAULT_APP_NAME = "pond";
export const APP_NAME_MAX_LENGTH = 10;
export const APP_NAME_STORAGE_KEY = "pinboard.appName";
export const APP_NAME_ALLOWED = "opencd";

const allowed = new Set(APP_NAME_ALLOWED.split(""));

export const sanitizeAppName = (value: string): string => {
  const normalized = value.normalize("NFKD").toLowerCase();
  let name = "";

  for (const character of normalized) {
    if (!allowed.has(character)) continue;
    name += character;
    if (name.length >= APP_NAME_MAX_LENGTH) break;
  }

  return name;
};

export const resolveAppName = (value: string | null | undefined): string =>
  sanitizeAppName(value ?? "") || DEFAULT_APP_NAME;

export const appNameTitle = (name: string): string => `${resolveAppName(name)} — keep what matters`;
