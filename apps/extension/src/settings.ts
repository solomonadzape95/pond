export type ExtensionSettings = {
  syncCode: string;
  webUrl: string;
};

const KEY = "pinboard.settings";

export const DEFAULT_SETTINGS: ExtensionSettings = {
  syncCode: "",
  webUrl: import.meta.env.WXT_PUBLIC_WEB_URL ?? "http://localhost:3000",
};

export const getSettings = async (): Promise<ExtensionSettings> => {
  const stored = await browser.storage.local.get(KEY);
  return { ...DEFAULT_SETTINGS, ...(stored[KEY] as Partial<ExtensionSettings> | undefined) };
};

export const saveSettings = async (settings: ExtensionSettings): Promise<void> => {
  await browser.storage.local.set({ [KEY]: settings });
};
