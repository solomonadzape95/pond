/**
 * A device-token connection to the user's account pond. The token is a
 * revocable, board-scoped credential; the pond key itself is sealed in the
 * extension keyring, never stored here.
 */
export type AccountConnection = {
  boardId: string;
  deviceToken: string;
  deviceId: string;
  label: string;
  /** Pond-scoped store id for the account pond's local cache. */
  pondId: string;
  connectedAt: number;
  /** `revoked` once the server rejects the token; captures stay local. */
  status: "ok" | "revoked";
};

export type ExtensionSettings = {
  webUrl: string;
  /** Legacy sync code. Ignored while an account is connected. */
  syncCode: string;
  /** Device-only pond that receives captures when nothing is connected. */
  localPondId: string;
  /** Linkding-style auto-tag rules, one `<url-pattern> <tags...>` per line. */
  autoTagRules: string;
  account: AccountConnection | null;
};

const KEY = "pinboard.settings";

export const DEFAULT_WEB_URL =
  import.meta.env.WXT_PUBLIC_WEB_URL?.trim() || "http://localhost:3000";

export const DEFAULT_SETTINGS: ExtensionSettings = {
  webUrl: DEFAULT_WEB_URL,
  syncCode: "",
  localPondId: "",
  autoTagRules: "",
  account: null,
};

export const accountPondId = (boardId: string): string => `account:${boardId}`;
export const legacyPondId = (boardId: string): string => `legacy:${boardId}`;

/**
 * Reads settings and fills in a stable local pond id on first use. Older
 * `{ syncCode, webUrl }` settings load unchanged.
 */
export const getSettings = async (): Promise<ExtensionSettings> => {
  const stored = await browser.storage.local.get(KEY);
  const settings: ExtensionSettings = {
    ...DEFAULT_SETTINGS,
    ...(stored[KEY] as Partial<ExtensionSettings> | undefined),
  };
  if (!settings.localPondId) {
    settings.localPondId = `local:${crypto.randomUUID()}`;
    await browser.storage.local.set({ [KEY]: settings });
  }
  return settings;
};

export const saveSettings = async (settings: ExtensionSettings): Promise<void> => {
  await browser.storage.local.set({ [KEY]: settings });
};

export const updateSettings = async (
  patch: Partial<ExtensionSettings>,
): Promise<ExtensionSettings> => {
  const next = { ...(await getSettings()), ...patch };
  await saveSettings(next);
  return next;
};

export const normalizeWebUrl = (value: string): string => {
  const trimmed = value.trim().replace(/\/+$/, "");
  const url = new URL(trimmed);
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error("The dashboard URL must start with http:// or https://");
  }
  return url.origin;
};

/** True for http(s) URLs served from the local machine on any port. */
export const isLocalOrigin = (value: string): boolean => {
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "http:" && url.protocol !== "https:") return false;
    return (
      url.hostname === "localhost" ||
      url.hostname === "127.0.0.1" ||
      url.hostname === "[::1]" ||
      url.hostname === "::1"
    );
  } catch {
    return false;
  }
};

/**
 * Adopts the Pond web app origin that just announced itself over the bridge.
 * Only updates an unlinked extension that is currently pointed at a local URL,
 * and only accepts either a local dev origin or this build's own configured
 * `DEFAULT_WEB_URL`, so a production or account-linked install is never
 * redirected to an untrusted site.
 */
export const adoptLocalWebUrl = async (origin: string): Promise<boolean> => {
  let normalized: string;
  try {
    normalized = normalizeWebUrl(origin);
  } catch {
    return false;
  }
  let configuredDefault: string | null = null;
  try {
    configuredDefault = normalizeWebUrl(DEFAULT_WEB_URL);
  } catch {
    configuredDefault = null;
  }
  if (!isLocalOrigin(normalized) && normalized !== configuredDefault) return false;
  const settings = await getSettings();
  if (
    settings.account ||
    !isLocalOrigin(settings.webUrl) ||
    settings.webUrl === normalized
  ) {
    return false;
  }
  await updateSettings({ webUrl: normalized });
  return true;
};
