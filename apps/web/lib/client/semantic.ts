import { useSyncExternalStore } from "react";

/**
 * Smart search: an optional in-browser sentence model. The user is asked
 * once; the answer is stored per browser. Nothing is downloaded until they
 * turn it on, and turning it off stops the worker.
 */
export type SmartSearchChoice = "on" | "off" | "unset";
export type SmartSearchStatus =
  | { state: "off" }
  | { state: "loading"; progress: number }
  | { state: "ready" }
  | { state: "error"; message: string };

const CHOICE_KEY = "pinboard.smartSearch";
const CHOICE_EVENT = "pinboard:smart-search";

const readChoice = (): SmartSearchChoice => {
  try {
    const value = window.localStorage.getItem(CHOICE_KEY);
    return value === "on" || value === "off" ? value : "unset";
  } catch {
    return "unset";
  }
};

const subscribeChoice = (onChange: () => void) => {
  const onStorage = (event: StorageEvent) => {
    if (event.key === CHOICE_KEY) onChange();
  };
  window.addEventListener(CHOICE_EVENT, onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(CHOICE_EVENT, onChange);
    window.removeEventListener("storage", onStorage);
  };
};

export const useSmartSearchChoice = (): SmartSearchChoice =>
  useSyncExternalStore(subscribeChoice, readChoice, () => "unset");

// ---------------------------------------------------------------------------
// Worker and status
// ---------------------------------------------------------------------------

let worker: Worker | null = null;
let status: SmartSearchStatus = { state: "off" };
const statusListeners = new Set<() => void>();
const pending = new Map<number, { resolve: (vectors: number[][]) => void; reject: (error: Error) => void }>();
const fileProgress = new Map<string, { loaded: number; total: number }>();
let nextId = 1;

const setStatus = (next: SmartSearchStatus) => {
  status = next;
  for (const listener of statusListeners) listener();
};

const stopWorker = () => {
  worker?.terminate();
  worker = null;
  fileProgress.clear();
  for (const { reject } of pending.values()) reject(new Error("Smart search was turned off."));
  pending.clear();
  setStatus({ state: "off" });
};

const startWorker = () => {
  if (worker) return;
  worker = new Worker(new URL("./semantic.worker.ts", import.meta.url), { type: "module" });
  setStatus({ state: "loading", progress: 0 });
  worker.addEventListener("message", (event: MessageEvent) => {
    const message = event.data as
      | { type: "progress"; file: string; loaded: number; total: number }
      | { type: "ready" }
      | { type: "error"; message: string }
      | { type: "vectors"; id: number; vectors?: number[][]; error?: string };
    if (message.type === "progress") {
      fileProgress.set(message.file, { loaded: message.loaded, total: message.total });
      let loaded = 0;
      let total = 0;
      for (const file of fileProgress.values()) {
        loaded += file.loaded;
        total += file.total;
      }
      if (status.state === "loading") setStatus({ state: "loading", progress: total ? loaded / total : 0 });
    } else if (message.type === "ready") {
      setStatus({ state: "ready" });
    } else if (message.type === "error") {
      setStatus({ state: "error", message: message.message });
    } else if (message.type === "vectors") {
      const request = pending.get(message.id);
      pending.delete(message.id);
      if (!request) return;
      if (message.vectors) request.resolve(message.vectors);
      else request.reject(new Error(message.error ?? "Embedding failed."));
    }
  });
  worker.addEventListener("error", () => setStatus({ state: "error", message: "The search model could not start." }));
  worker.postMessage({ type: "load" });
};

export const setSmartSearch = (choice: "on" | "off"): void => {
  try {
    window.localStorage.setItem(CHOICE_KEY, choice);
  } catch {
    // Blocked storage: the choice still applies to this tab.
  }
  window.dispatchEvent(new Event(CHOICE_EVENT));
  if (choice === "on") startWorker();
  else stopWorker();
};

/** Starts the worker on load when the user already said yes. */
export const resumeSmartSearch = (): void => {
  if (readChoice() === "on") startWorker();
};

export const useSmartSearchStatus = (): SmartSearchStatus =>
  useSyncExternalStore(
    (listener) => {
      statusListeners.add(listener);
      return () => statusListeners.delete(listener);
    },
    () => status,
    () => status,
  );

/** Embeds texts with the sentence model. Rejects when smart search is off. */
export const embedTexts = (texts: string[]): Promise<number[][]> => {
  if (!worker) return Promise.reject(new Error("Smart search is off."));
  if (!texts.length) return Promise.resolve([]);
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    worker!.postMessage({ type: "embed", id, texts });
  });
};
