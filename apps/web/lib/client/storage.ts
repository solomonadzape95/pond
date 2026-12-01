const KEY = "pinboard.syncCode";

export const loadSyncCode = (): string | null => {
  try {
    return window.localStorage.getItem(KEY);
  } catch {
    return null;
  }
};

export const saveSyncCode = (code: string): void => {
  window.localStorage.setItem(KEY, code);
};

export const clearSyncCode = (): void => {
  window.localStorage.removeItem(KEY);
};
