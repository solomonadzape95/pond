import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { parseSyncCode } from "@pinboard/core/sync-code";
import {
  LAST_IMPORT_KEY,
  SYNC_STATE_KEY,
  send,
  type ActionResult,
  type CaptureResult,
  type ExtensionStatus,
  type ImportProgress,
  type PinSummary,
  type PopupInitData,
  type SyncStateSnapshot,
  type XImportResponse,
} from "@/src/messages";
import { Icon } from "@/src/icon";
import {
  formatRelativeTime,
  hostOf,
  importSummary,
  mergeUniqueTags,
  parseTagInput,
  syncStatusText,
} from "@/src/popup-helpers";
import { getSettings, normalizeWebUrl, updateSettings } from "@/src/settings";
import {
  IMPORT_PROGRESS_KEY,
  IMPORT_RUNNING_KEY,
  isXBookmarksUrl,
  X_IMPORT_DEFAULT,
  X_IMPORT_MAX,
} from "@/src/x-bookmarks-url";

const IMPORT_RESULT_TTL = 10 * 60 * 1000;
const MAX_TAGS = 20;
const IS_MAC =
  typeof navigator !== "undefined" && /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);

type TabInfo = { id?: number; title: string; url: string };
type SearchResponse = { pins: PinSummary[]; total: number };
type UpdatePinResponse = { ok: boolean; pin?: PinSummary; error?: string };
type RestorePinResponse = { ok: boolean; pin?: PinSummary; error?: string };
type MutationResponse = { ok: boolean; error?: string };
type Receipt = {
  pin: PinSummary;
  updated: boolean;
  relatedPins: PinSummary[];
  syncError?: string;
  outcome?: "synced" | "local" | "locked" | "revoked";
};
type RemovedPin = { pin: PinSummary; source: "drop" | "search" };

const isSavableUrl = (raw: string | undefined): boolean => {
  if (!raw) return false;
  try {
    const url = new URL(raw);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
};

const originOf = (raw: string | undefined): string => {
  if (!raw) return "";
  try {
    const url = new URL(raw);
    return url.protocol === "http:" || url.protocol === "https:" ? url.origin : "";
  } catch {
    return "";
  }
};

const isTypingTarget = (target: EventTarget | null): boolean => {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    target.isContentEditable
  );
};

const toSummary = (pin: PinSummary): PinSummary => ({
  id: pin.id,
  url: pin.url,
  urlCanonical: pin.urlCanonical,
  domain: pin.domain,
  title: pin.title,
  description: pin.description,
  ...(pin.image ? { image: pin.image } : {}),
  ...(pin.note ? { note: pin.note } : {}),
  ...(pin.selection ? { selection: pin.selection } : {}),
  ...(pin.unread !== undefined ? { unread: pin.unread } : {}),
  tags: [...pin.tags],
  createdAt: pin.createdAt,
  updatedAt: pin.updatedAt,
});

const sameTags = (a: string[], b: string[]): boolean =>
  a.length === b.length && a.every((tag, index) => tag === b[index]);

function App() {
  const [tab, setTab] = useState<TabInfo | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [status, setStatus] = useState<ExtensionStatus | null>(null);
  const [view, setView] = useState<"drop" | "search" | "settings">("drop");

  const [existingPin, setExistingPin] = useState<PinSummary | null>(null);
  const [suggestedTags, setSuggestedTags] = useState<string[]>([]);
  const [selection, setSelection] = useState("");
  const [relatedPins, setRelatedPins] = useState<PinSummary[]>([]);
  const [totalDrops, setTotalDrops] = useState(0);
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [syncState, setSyncState] = useState<SyncStateSnapshot>({ state: "idle" });

  const [tags, setTags] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState("");
  const [unread, setUnread] = useState(false);
  const [note, setNote] = useState("");
  const [noteOpen, setNoteOpen] = useState(false);

  const [saving, setSaving] = useState(false);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [removed, setRemoved] = useState<RemovedPin | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const [webUrl, setWebUrl] = useState("");
  const [syncCode, setSyncCode] = useState("");
  const [autoTagRules, setAutoTagRules] = useState("");
  const [connectCode, setConnectCode] = useState("");
  const [recoveryCode, setRecoveryCode] = useState("");
  const [confirmingMove, setConfirmingMove] = useState(false);
  const [confirmingDisconnect, setConfirmingDisconnect] = useState(false);
  const [importLimit, setImportLimit] = useState(String(X_IMPORT_DEFAULT));
  const [importing, setImporting] = useState(false);
  const [importProgress, setImportProgress] = useState<ImportProgress | null>(null);
  const [importResult, setImportResult] = useState<XImportResponse | null>(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<PinSummary[]>([]);
  const [searchTotal, setSearchTotal] = useState(0);
  const [searchLoading, setSearchLoading] = useState(false);
  const [highlighted, setHighlighted] = useState(0);
  const [searchVersion, setSearchVersion] = useState(0);
  const [searchFocusToken, setSearchFocusToken] = useState(0);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const importAwaitingRef = useRef(false);

  /** Keeps sync progress and X import state live while the popup stays open. */
  useEffect(() => {
    const onChanged = (changes: Record<string, { newValue?: unknown }>, area: string) => {
      if (area !== "local") return;
      if (SYNC_STATE_KEY in changes) {
        const next = changes[SYNC_STATE_KEY]?.newValue as SyncStateSnapshot | undefined;
        if (
          next &&
          typeof next === "object" &&
          (next.state === "idle" || next.state === "syncing" || next.state === "error")
        ) {
          setSyncState(next);
          if (next.state === "idle" && next.outcome === "synced") {
            setPendingSyncCount(0);
          }
        } else {
          setSyncState({ state: "idle" });
        }
      }
      if (LAST_IMPORT_KEY in changes) {
        const next = changes[LAST_IMPORT_KEY]?.newValue as XImportResponse | undefined;
        if (next) {
          setImportResult(next);
          setImporting(false);
          if (!importAwaitingRef.current && next.ok && next.added) {
            const added = next.added;
            setTotalDrops((count) => count + added);
          }
        }
      }
      if (IMPORT_RUNNING_KEY in changes) {
        setImporting(Boolean(changes[IMPORT_RUNNING_KEY]?.newValue));
      }
      if (IMPORT_PROGRESS_KEY in changes) {
        const next = changes[IMPORT_PROGRESS_KEY]?.newValue as ImportProgress | undefined;
        setImportProgress(next && typeof next === "object" ? next : null);
      }
    };
    browser.storage.onChanged.addListener(onChanged);
    return () => browser.storage.onChanged.removeListener(onChanged);
  }, []);

  /** One-round-trip hydration: tab + settings in parallel, then pinboard:init. */
  useEffect(() => {
    let cancelled = false;
    const hydrate = async () => {
      try {
        const [tabs, settings] = await Promise.all([
          browser.tabs.query({ active: true, currentWindow: true }),
          getSettings(),
        ]);
        const active = tabs[0];
        if (cancelled) return;
        setTab(
          active
            ? { id: active.id, title: active.title ?? "", url: active.url ?? "" }
            : null,
        );
        setWebUrl(settings.webUrl);
        setSyncCode(settings.syncCode);
        setAutoTagRules(settings.autoTagRules);

        const data = await send<PopupInitData>({
          type: "pinboard:init",
          tabId: active?.id,
          url: active?.url,
          title: active?.title,
        });
        if (cancelled) return;

        setStatus(data.status);
        setExistingPin(data.existingPin);
        setUnread(Boolean(data.existingPin?.unread));
        setSuggestedTags(data.suggestedTags);
        setSelection(data.selection);
        setRelatedPins(data.relatedPins);
        setTotalDrops(data.totalDrops);
        setPendingSyncCount(data.pendingSyncCount);
        setSyncState(data.syncState);
        setImporting(data.importRunning);
        setImportProgress(data.importProgress);
        if (data.lastImport && Date.now() - data.lastImport.finishedAt < IMPORT_RESULT_TTL) {
          setImportResult(data.lastImport);
        }
        if (data.existingPin) {
          setTags(data.existingPin.tags);
          setNote(data.existingPin.note ?? "");
          setNoteOpen(Boolean(data.existingPin.note));
        } else {
          setTags(mergeUniqueTags(data.suggestedTags, [], MAX_TAGS));
          setNote("");
          setNoteOpen(false);
        }
      } catch (cause) {
        if (!cancelled) {
          setError(cause instanceof Error ? cause.message : "Could not load the popup.");
        }
      } finally {
        if (!cancelled) setHydrated(true);
      }
    };
    void hydrate();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (view !== "search") return;
    searchInputRef.current?.focus();
  }, [view, searchFocusToken]);

  useEffect(() => {
    if (view !== "search") return;
    let cancelled = false;
    setSearchLoading(true);
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const response = await send<SearchResponse>({
            type: "pinboard:search",
            query: searchQuery,
            limit: 30,
          });
          if (cancelled) return;
          setSearchResults(Array.isArray(response?.pins) ? response.pins : []);
          setSearchTotal(response?.total ?? 0);
          setHighlighted(0);
        } catch (cause) {
          if (!cancelled) {
            setSearchResults([]);
            setSearchTotal(0);
            setError(cause instanceof Error ? cause.message : "Could not search your pond.");
          }
        } finally {
          if (!cancelled) setSearchLoading(false);
        }
      })();
    }, 60);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [view, searchQuery, searchVersion]);

  useEffect(() => {
    setHighlighted((index) => {
      if (!searchResults.length) return 0;
      return Math.min(Math.max(index, 0), searchResults.length - 1);
    });
  }, [searchResults.length]);

  const refreshStatus = useCallback(async () => {
    try {
      setStatus(await send<ExtensionStatus>({ type: "pinboard:status" }));
    } catch {
      // Keep the last known status; the next action will refresh it.
    }
  }, []);

  const openWall = () => {
    void browser.tabs.create({ url: status?.webUrl ?? webUrl });
  };

  const openDevices = () => {
    void browser.tabs.create({ url: `${status?.webUrl ?? webUrl}/#profile` });
  };

  const openPin = (pin: PinSummary) => {
    if (pin.url) void browser.tabs.create({ url: pin.url });
  };

  const addTags = (raw: string) => {
    const parsed = parseTagInput(raw);
    if (parsed.length) setTags((previous) => mergeUniqueTags(previous, parsed, MAX_TAGS));
    setTagInput("");
  };

  const removeTag = (tagToRemove: string) => {
    setTags((previous) => previous.filter((tag) => tag !== tagToRemove));
  };

  const handleTagKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter" || event.key === ",") {
      event.preventDefault();
      if (tagInput.trim()) addTags(tagInput);
    } else if (event.key === "Backspace" && tagInput === "") {
      event.preventDefault();
      setTags((previous) => previous.slice(0, -1));
    }
  };

  const effectiveTags = mergeUniqueTags(tags, parseTagInput(tagInput), MAX_TAGS);
  const cleanNote = note.trim();
  const tagsChanged = Boolean(existingPin && !sameTags(effectiveTags, existingPin.tags));
  const noteChanged = cleanNote !== (existingPin?.note ?? "");
  const unreadChanged = Boolean(existingPin && unread !== (existingPin.unread ?? false));
  const edited = Boolean(existingPin && (tagsChanged || noteChanged || unreadChanged));
  const savable = isSavableUrl(tab?.url);
  const xBookmarks = isXBookmarksUrl(tab?.url);
  const domain = tab ? hostOf(tab.url) : "";

  const buildOptimisticPin = (nextTags: string[], nextNote: string): PinSummary => {
    const now = Date.now();
    const base = existingPin;
    const chosenSelection = base?.selection ?? selection;
    return {
      id: base?.id ?? `pending:${now}`,
      url: base?.url ?? tab?.url ?? "",
      urlCanonical: base?.urlCanonical ?? tab?.url ?? "",
      domain: base?.domain ?? hostOf(tab?.url ?? ""),
      title: base?.title ?? tab?.title ?? "",
      description: base?.description ?? "",
      ...(base?.image ? { image: base.image } : {}),
      ...(nextNote ? { note: nextNote } : {}),
      ...(chosenSelection ? { selection: chosenSelection } : {}),
      ...(unread ? { unread: true } : {}),
      tags: nextTags,
      createdAt: base?.createdAt ?? now,
      updatedAt: now,
    };
  };

  const capturePage = async () => {
    if (!tab || !savable || saving) return;
    const nextTags = effectiveTags;
    const wasExisting = Boolean(existingPin);
    const optimistic = buildOptimisticPin(nextTags, cleanNote);
    setSaving(true);
    setError(null);
    setNotice(null);
    setRemoved(null);
    setReceipt({
      pin: optimistic,
      updated: wasExisting,
      relatedPins: relatedPins.slice(0, 3),
    });
    try {
      const response = await send<CaptureResult>({
        type: "pinboard:capture",
        ...(cleanNote ? { note: cleanNote } : {}),
        tags: nextTags,
        unread,
        ...(tab.id !== undefined ? { tabId: tab.id } : {}),
      });
      if (!response.ok) {
        setReceipt(null);
        setError(response.error ?? "Could not drop this page.");
        return;
      }
      const savedPin = response.pin ? toSummary(response.pin) : optimistic;
      const nextRelated =
        Array.isArray(response.relatedPins) && response.relatedPins.length
          ? response.relatedPins
          : relatedPins;
      setReceipt({
        pin: savedPin,
        updated: response.updated || wasExisting,
        relatedPins: nextRelated.slice(0, 3),
        ...(response.syncError ? { syncError: response.syncError } : {}),
        ...(response.outcome ? { outcome: response.outcome } : {}),
      });
      setExistingPin(savedPin);
      setTags(mergeUniqueTags(savedPin.tags, [], MAX_TAGS));
      setTagInput("");
      setUnread(Boolean(savedPin.unread));
      setNote(savedPin.note ?? "");
      setNoteOpen(Boolean(savedPin.note));
      setRelatedPins(nextRelated);
      if (!wasExisting) setTotalDrops((count) => count + 1);
    } catch (cause) {
      setReceipt(null);
      setError(cause instanceof Error ? cause.message : "Could not drop this page.");
    } finally {
      setSaving(false);
    }
  };

  const updateExisting = async () => {
    if (!existingPin || saving) return;
    const nextTags = effectiveTags;
    const optimistic = buildOptimisticPin(nextTags, cleanNote);
    setSaving(true);
    setError(null);
    setNotice(null);
    setRemoved(null);
    setReceipt({
      pin: optimistic,
      updated: true,
      relatedPins: relatedPins.slice(0, 3),
    });
    try {
      const response = await send<UpdatePinResponse>({
        type: "pinboard:update-pin",
        id: existingPin.id,
        note: cleanNote,
        tags: nextTags,
        unread,
      });
      if (!response.ok) {
        setReceipt(null);
        setError(response.error ?? "Could not update this drop.");
        return;
      }
      const savedPin = response.pin ? toSummary(response.pin) : optimistic;
      setReceipt({
        pin: savedPin,
        updated: true,
        relatedPins: relatedPins.slice(0, 3),
      });
      setExistingPin(savedPin);
      setTags(mergeUniqueTags(savedPin.tags, [], MAX_TAGS));
      setTagInput("");
      setUnread(Boolean(savedPin.unread));
      setNote(savedPin.note ?? "");
      setNoteOpen(Boolean(savedPin.note));
    } catch (cause) {
      setReceipt(null);
      setError(cause instanceof Error ? cause.message : "Could not update this drop.");
    } finally {
      setSaving(false);
    }
  };

  const submitDropShortcut = () => {
    if (!savable || saving) return;
    if (existingPin && edited) void updateExisting();
    else void capturePage();
  };

  /** Runs a background action and keeps secrets out of state afterwards. */
  const runAction = async (name: string, request: Parameters<typeof send>[0]) => {
    setBusy(name);
    setError(null);
    setNotice(null);
    try {
      const response = await send<ActionResult>(request);
      if (response.status) setStatus(response.status);
      if (!response.ok) setError(response.error ?? "Something went wrong.");
      if (response.notice) setNotice(response.notice);
      return response.ok;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Something went wrong.");
      return false;
    } finally {
      setBusy(null);
    }
  };

  const connect = async () => {
    const ok = await runAction("connect", {
      type: "pinboard:connect",
      connectCode,
      recoveryCode,
      webUrl,
    });
    if (ok) {
      setConnectCode("");
      setRecoveryCode("");
    }
  };

  const unlock = async () => {
    if (await runAction("unlock", { type: "pinboard:unlock", recoveryCode })) {
      setRecoveryCode("");
    }
  };

  const disconnect = async () => {
    await runAction("disconnect", { type: "pinboard:disconnect" });
    setConfirmingDisconnect(false);
  };

  const moveLocal = async () => {
    await runAction("move", { type: "pinboard:move-local" });
    setConfirmingMove(false);
  };

  const syncNow = async () => {
    await runAction("sync", { type: "pinboard:sync" });
  };

  const saveConnectionSettings = async () => {
    setError(null);
    setNotice(null);
    let url: string;
    try {
      url = normalizeWebUrl(webUrl);
    } catch {
      setError("The dashboard URL is not valid.");
      return;
    }
    if (syncCode.trim()) {
      try {
        parseSyncCode(syncCode);
      } catch {
        setError("That sync code looks malformed.");
        return;
      }
    }
    await updateSettings({
      webUrl: url,
      syncCode: syncCode.trim(),
      autoTagRules: autoTagRules.trim(),
    });
    setWebUrl(url);
    setAutoTagRules(autoTagRules.trim());
    setNotice("saved.");
    await refreshStatus();
  };

  const saveAutoTagRules = async () => {
    setError(null);
    setNotice(null);
    await updateSettings({ autoTagRules: autoTagRules.trim() });
    setAutoTagRules(autoTagRules.trim());
    setNotice("saved.");
  };

  const importBookmarks = async () => {
    if (!tab?.id || importing) return;
    const parsed = Number.parseInt(importLimit, 10) || X_IMPORT_DEFAULT;
    const limit = Math.min(Math.max(parsed, 1), X_IMPORT_MAX);
    setImportLimit(String(limit));
    setImporting(true);
    setImportResult(null);
    setImportProgress(null);
    setError(null);
    importAwaitingRef.current = true;
    await browser.storage.local.remove(LAST_IMPORT_KEY);
    try {
      const response = await send<XImportResponse>({
        type: "pinboard:import-x",
        tabId: tab.id,
        limit,
      });
      setImportResult(response);
      if (response.ok && response.added) {
        setTotalDrops((count) => count + (response.added ?? 0));
      }
    } catch (cause) {
      setImportResult({
        ok: false,
        error: cause instanceof Error ? cause.message : "Could not import bookmarks.",
        finishedAt: Date.now(),
      });
    } finally {
      importAwaitingRef.current = false;
      setImporting(false);
      setImportProgress(null);
    }
  };

  const removeExisting = async () => {
    if (!existingPin || busy !== null) return;
    const pin = existingPin;
    setBusy("remove");
    setError(null);
    setNotice(null);
    try {
      const response = await send<MutationResponse>({
        type: "pinboard:delete-pin",
        id: pin.id,
      });
      if (!response.ok) {
        setError(response.error ?? "Could not remove this drop.");
        return;
      }
      setExistingPin(null);
      setRemoved({ pin, source: "drop" });
      setTotalDrops((count) => Math.max(0, count - 1));
      setTags(mergeUniqueTags(suggestedTags, [], MAX_TAGS));
      setTagInput("");
      setUnread(false);
      setNote("");
      setNoteOpen(false);
      setRelatedPins([]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not remove this drop.");
    } finally {
      setBusy(null);
    }
  };

  const removeFromReceipt = async () => {
    if (!receipt || busy !== null) return;
    const pin = receipt.pin;
    setBusy("remove");
    setError(null);
    setNotice(null);
    try {
      const response = await send<MutationResponse>({
        type: "pinboard:delete-pin",
        id: pin.id,
      });
      if (!response.ok) {
        setError(response.error ?? "Could not remove this drop.");
        return;
      }
      setReceipt(null);
      setExistingPin(null);
      setRemoved({ pin, source: "drop" });
      setTotalDrops((count) => Math.max(0, count - 1));
      setTags(mergeUniqueTags(suggestedTags, [], MAX_TAGS));
      setTagInput("");
      setUnread(false);
      setNote("");
      setNoteOpen(false);
      setRelatedPins([]);
      setView("drop");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not remove this drop.");
    } finally {
      setBusy(null);
    }
  };

  const deleteSearchPin = async (pin: PinSummary) => {
    if (deletingId !== null) return;
    setDeletingId(pin.id);
    setError(null);
    try {
      const response = await send<MutationResponse>({
        type: "pinboard:delete-pin",
        id: pin.id,
      });
      if (!response.ok) {
        setError(response.error ?? "Could not remove this drop.");
        return;
      }
      setSearchResults((previous) => previous.filter((item) => item.id !== pin.id));
      setSearchTotal((count) => Math.max(0, count - 1));
      setTotalDrops((count) => Math.max(0, count - 1));
      setRemoved({ pin, source: "search" });
      if (existingPin?.id === pin.id) {
        setExistingPin(null);
        setTags(mergeUniqueTags(suggestedTags, [], MAX_TAGS));
        setTagInput("");
        setUnread(false);
        setNote("");
        setNoteOpen(false);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not remove this drop.");
    } finally {
      setDeletingId(null);
    }
  };

  const restoreRemoved = async () => {
    if (!removed || busy !== null) return;
    const { pin, source } = removed;
    setBusy("restore");
    setError(null);
    try {
      const response = await send<RestorePinResponse>({
        type: "pinboard:restore-pin",
        id: pin.id,
      });
      if (!response.ok) {
        setError(response.error ?? "Could not restore this drop.");
        return;
      }
      const restored = response.pin ? toSummary(response.pin) : pin;
      setRemoved(null);
      setTotalDrops((count) => count + 1);
      if (source === "search") {
        setSearchVersion((version) => version + 1);
        setSearchTotal((count) => count + 1);
        if (!existingPin && tab && isSavableUrl(tab.url) && restored.url === tab.url) {
          setExistingPin(restored);
          setTags(mergeUniqueTags(restored.tags, [], MAX_TAGS));
          setUnread(Boolean(restored.unread));
          setNote(restored.note ?? "");
          setNoteOpen(Boolean(restored.note));
        }
      } else {
        setExistingPin(restored);
        setTags(mergeUniqueTags(restored.tags, [], MAX_TAGS));
        setUnread(Boolean(restored.unread));
        setNote(restored.note ?? "");
        setNoteOpen(Boolean(restored.note));
        setRelatedPins((previous) => previous.slice(0, 3));
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not restore this drop.");
    } finally {
      setBusy(null);
    }
  };

  const resetTransient = () => {
    setError(null);
    setNotice(null);
    setConfirmingMove(false);
    setConfirmingDisconnect(false);
  };

  const goDrop = () => {
    setView("drop");
    setReceipt(null);
    resetTransient();
  };

  const openSearchView = () => {
    setReceipt(null);
    setView("search");
    setSearchFocusToken((token) => token + 1);
    setError(null);
  };

  const toggleSearch = () => {
    if (view === "search") {
      setView("drop");
      setError(null);
    } else {
      openSearchView();
    }
  };

  const toggleSettings = () => {
    if (view === "settings") {
      setView("drop");
    } else {
      setReceipt(null);
      setView("settings");
    }
    resetTransient();
  };

  const editSaved = () => {
    if (!receipt) return;
    const pin = receipt.pin;
    setExistingPin(pin);
    setTags(mergeUniqueTags(pin.tags, [], MAX_TAGS));
    setTagInput("");
    setUnread(Boolean(pin.unread));
    setNote(pin.note ?? "");
    setNoteOpen(Boolean(pin.note));
    setReceipt(null);
    setView("drop");
    setError(null);
  };

  /**
   * Global shortcuts: Escape leaves settings/search, `/` opens search, Enter
   * saves/updates from the drop view, Cmd/Ctrl+Enter saves from anywhere.
   */
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing = isTypingTarget(target);
      const modifier = event.metaKey || event.ctrlKey;

      if (event.key === "Escape") {
        if (view === "search") {
          event.preventDefault();
          if (searchQuery) {
            setSearchQuery("");
            setHighlighted(0);
          } else {
            setView("drop");
          }
        } else if (view === "settings") {
          event.preventDefault();
          setView("drop");
          resetTransient();
        }
        return;
      }

      if (event.key === "/" && !typing && !modifier && !event.altKey) {
        event.preventDefault();
        openSearchView();
        return;
      }

      if (view === "search") {
        if (event.key === "ArrowDown") {
          event.preventDefault();
          setHighlighted((index) =>
            Math.min(Math.max(searchResults.length - 1, 0), index + 1),
          );
        } else if (event.key === "ArrowUp") {
          event.preventDefault();
          setHighlighted((index) => Math.max(0, index - 1));
        } else if (event.key === "Enter") {
          if (target?.tagName === "BUTTON" || target?.tagName === "A") return;
          const selected = searchResults[highlighted] ?? searchResults[0];
          if (selected) {
            event.preventDefault();
            openPin(selected);
          }
        }
        return;
      }

      if (view === "drop" && !receipt) {
        if (modifier && event.key === "Enter") {
          if (savable && !saving) {
            event.preventDefault();
            submitDropShortcut();
          }
          return;
        }
        if (
          event.key === "Enter" &&
          !modifier &&
          !event.altKey &&
          !event.shiftKey &&
          !typing
        ) {
          const tagName = target?.tagName;
          if (tagName === "BUTTON" || tagName === "A" || tagName === "SUMMARY") return;
          if (savable && !saving) {
            event.preventDefault();
            submitDropShortcut();
          }
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const account = status?.account ?? null;
  const accountRevoked = account?.status === "revoked" || syncState.outcome === "revoked";
  const accountLocked = account?.locked || syncState.outcome === "locked";
  const headerDot =
    syncState.state === "error" || (account && accountRevoked)
      ? "error"
      : syncState.state === "syncing" || !hydrated
        ? "syncing"
        : account && accountLocked
          ? "warn"
          : "ok";
  const quickAddress = !account ? originOf(tab?.url) : "";
  const currentAddress = webUrl.trim().replace(/\/+$/, "");
  const showQuickAddress = Boolean(
    !account && quickAddress && quickAddress !== currentAddress,
  );
  const importLimitNumber = Math.min(
    Math.max(Number.parseInt(importLimit, 10) || X_IMPORT_DEFAULT, 1),
    X_IMPORT_MAX,
  );
  const progressLimit = importProgress?.limit ?? importLimitNumber;
  const progressFound = importProgress?.found ?? 0;
  const progressPct =
    progressLimit > 0
      ? Math.min(100, Math.max(0, Math.round((progressFound / progressLimit) * 100)))
      : 0;
  const receiptRelated = (
    receipt && receipt.relatedPins.length ? receipt.relatedPins : relatedPins
  ).slice(0, 3);
  const syncSummary = syncStatusText(status, syncState, pendingSyncCount);

  return (
    <main className="popup">
      <header className="head">
        <button
          type="button"
          className="wordmark"
          onClick={goDrop}
          title="Back to drop"
          aria-label="pond — back to drop"
        >
          <span className="wordmark-mark" aria-hidden="true" />
          <span>pond</span>
          <span className="status-dot wordmark-dot" data-state={headerDot} aria-hidden="true" />
        </button>
        <div className="head-actions">
          <button
            type="button"
            className={`icon-button${view === "search" ? " icon-button--active" : ""}`}
            onClick={toggleSearch}
            aria-label="Search your pond"
            aria-pressed={view === "search"}
            title="Search ( / )"
          >
            <Icon name="search" size={17} />
            {totalDrops > 0 ? (
              <span className="count-pill">{totalDrops > 99 ? "99+" : totalDrops}</span>
            ) : null}
          </button>
          <button
            type="button"
            className={`icon-button${view === "settings" ? " icon-button--active" : ""}`}
            onClick={toggleSettings}
            aria-label={view === "settings" ? "Close settings" : "Open settings"}
            aria-pressed={view === "settings"}
            title={view === "settings" ? "Close settings" : "Settings"}
          >
            {view === "settings" ? (
              <Icon name="close" size={18} />
            ) : (
              <Icon name="settings" size={18} />
            )}
          </button>
        </div>
      </header>

      {view === "settings" ? (
        <section className="view view--settings" aria-label="Settings">
          <h1 className="view-title">settings.</h1>

          <div className="group" aria-labelledby="account-heading">
            <h2 className="group-title" id="account-heading">
              account &amp; sync
            </h2>

            {account ? (
              <>
                <p className="status-line" role="status">
                  <span
                    className="status-dot"
                    data-state={
                      account.status === "revoked" ? "error" : account.locked ? "warn" : "ok"
                    }
                    aria-hidden="true"
                  />
                  {account.status === "revoked"
                    ? "disconnected"
                    : account.locked
                      ? "connected, locked"
                      : "connected"}
                  <span className="status-meta">{account.label}</span>
                </p>

                <div className="sync-row">
                  <span className="sync-status">{syncSummary}</span>
                  {account.status === "ok" ? (
                    <button
                      type="button"
                      className="mini-button"
                      onClick={() => void syncNow()}
                      disabled={busy !== null || syncState.state === "syncing"}
                    >
                      <Icon
                        name="sync"
                        size={13}
                        spin={busy === "sync" || syncState.state === "syncing"}
                      />
                      {busy === "sync" ? "syncing…" : "sync now"}
                    </button>
                  ) : null}
                </div>

                {account.status === "revoked" ? (
                  <p className="hint">
                    This browser was removed from your pond. Drops are still saved here.
                    Disconnect, then connect again with a new code.
                  </p>
                ) : null}

                {account.status === "ok" && account.locked ? (
                  <div className="field">
                    <label className="field-label" htmlFor="unlock-code">
                      recovery code
                    </label>
                    <input
                      id="unlock-code"
                      className="url-field"
                      value={recoveryCode}
                      onChange={(event) => setRecoveryCode(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" && busy === null && recoveryCode.trim()) {
                          event.preventDefault();
                          void unlock();
                        }
                      }}
                      placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
                      autoComplete="off"
                      spellCheck={false}
                    />
                    <button
                      type="button"
                      className="primary"
                      onClick={() => void unlock()}
                      disabled={busy !== null || !recoveryCode.trim()}
                    >
                      <Icon name="lock" size={17} />
                      {busy === "unlock" ? "unlocking…" : "unlock"}
                    </button>
                  </div>
                ) : null}

                {status && status.localCount > 0 && account.status === "ok" ? (
                  confirmingMove ? (
                    <div className="confirm">
                      <p className="hint">
                        Move {status.localCount} {status.localCount === 1 ? "drop" : "drops"} saved
                        on this browser into your pond? They sync once it&apos;s unlocked.
                      </p>
                      <div className="row">
                        <button
                          type="button"
                          className="primary"
                          onClick={() => void moveLocal()}
                          disabled={busy !== null}
                        >
                          {busy === "move" ? "moving…" : "move them"}
                        </button>
                        <button
                          type="button"
                          className="secondary"
                          onClick={() => setConfirmingMove(false)}
                        >
                          not now
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="secondary"
                      onClick={() => setConfirmingMove(true)}
                    >
                      move {status.localCount}{" "}
                      {status.localCount === 1 ? "drop" : "drops"} into your pond
                    </button>
                  )
                ) : null}

                {confirmingDisconnect ? (
                  <div className="confirm">
                    <p className="hint">
                      Disconnect this browser? It stops syncing and forgets the pond key. Drops
                      saved here stay.
                    </p>
                    <div className="row">
                      <button
                        type="button"
                        className="danger"
                        onClick={() => void disconnect()}
                        disabled={busy !== null}
                      >
                        {busy === "disconnect" ? "disconnecting…" : "disconnect"}
                      </button>
                      <button
                        type="button"
                        className="secondary"
                        onClick={() => setConfirmingDisconnect(false)}
                      >
                        cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => setConfirmingDisconnect(true)}
                  >
                    disconnect
                  </button>
                )}
              </>
            ) : (
              <>
                <p className="hint">
                  Sync your drops across devices. In your pond, go to{" "}
                  <button type="button" className="inline-link" onClick={openDevices}>
                    profile → settings → devices
                  </button>{" "}
                  and create a connect code.
                </p>
                <div className="field">
                  <label className="field-label" htmlFor="connect-code">
                    connect code
                  </label>
                  <input
                    id="connect-code"
                    className="url-field"
                    value={connectCode}
                    onChange={(event) => setConnectCode(event.target.value)}
                    onKeyDown={(event) => {
                      if (
                        event.key === "Enter" &&
                        busy === null &&
                        connectCode.trim() &&
                        recoveryCode.trim()
                      ) {
                        event.preventDefault();
                        void connect();
                      }
                    }}
                    placeholder="paste it here"
                    autoComplete="off"
                    spellCheck={false}
                  />
                </div>
                <div className="field">
                  <label className="field-label" htmlFor="recovery-code">
                    recovery code
                  </label>
                  <input
                    id="recovery-code"
                    className="url-field"
                    value={recoveryCode}
                    onChange={(event) => setRecoveryCode(event.target.value)}
                    onKeyDown={(event) => {
                      if (
                        event.key === "Enter" &&
                        busy === null &&
                        connectCode.trim() &&
                        recoveryCode.trim()
                      ) {
                        event.preventDefault();
                        void connect();
                      }
                    }}
                    placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
                    autoComplete="off"
                    spellCheck={false}
                  />
                </div>
                <button
                  type="button"
                  className="primary"
                  onClick={() => void connect()}
                  disabled={busy !== null || !connectCode.trim() || !recoveryCode.trim()}
                >
                  <Icon name="link" size={17} />
                  {busy === "connect" ? "connecting…" : "connect"}
                </button>
                <p className="fineprint">
                  Your recovery code unlocks the pond on this browser. It never leaves it.
                </p>
              </>
            )}
          </div>

          <div className="group" aria-labelledby="dashboard-heading">
            <h2 className="group-title" id="dashboard-heading">
              pond address
            </h2>
            <div className="field">
              <label className="field-label" htmlFor="dashboard-url">
                url
              </label>
              <input
                id="dashboard-url"
                className="url-field"
                value={webUrl}
                onChange={(event) => setWebUrl(event.target.value)}
                onKeyDown={(event) => {
                  if (!account && event.key === "Enter") {
                    event.preventDefault();
                    void saveConnectionSettings();
                  }
                }}
                placeholder="http://localhost:3000"
                spellCheck={false}
                disabled={Boolean(account)}
                title={account ? "Disconnect to change the address." : undefined}
              />
              {showQuickAddress ? (
                <button
                  type="button"
                  className="inline-link quick-fill"
                  onClick={() => setWebUrl(quickAddress)}
                >
                  use {quickAddress}
                </button>
              ) : null}
            </div>

            {!account ? (
              <details className="legacy">
                <summary>use a sync code instead</summary>
                <div className="field">
                  <label className="field-label" htmlFor="sync-code">
                    sync code
                  </label>
                  <textarea
                    id="sync-code"
                    className="sync-field"
                    rows={3}
                    value={syncCode}
                    onChange={(event) => setSyncCode(event.target.value)}
                    placeholder="pinboard://..."
                    spellCheck={false}
                  />
                </div>
                <p className="fineprint">
                  Changing or clearing it never deletes drops saved here.
                </p>
              </details>
            ) : null}

            {!account ? (
              <button
                type="button"
                className="primary"
                onClick={() => void saveConnectionSettings()}
              >
                <Icon name="check" size={16} />
                save
              </button>
            ) : null}
          </div>

          <div className="group" aria-labelledby="autotag-heading">
            <h2 className="group-title" id="autotag-heading">
              auto-tagging
            </h2>
            <div className="field">
              <label className="field-label" htmlFor="auto-tag-rules">
                rules
              </label>
              <textarea
                id="auto-tag-rules"
                className="rules-field"
                rows={3}
                value={autoTagRules}
                onChange={(event) => setAutoTagRules(event.target.value)}
                placeholder={'youtube.com video\ngithub.com "open source"'}
                spellCheck={false}
              />
            </div>
            <p className="hint">One rule per line: a domain or url pattern, then tags.</p>
            <button type="button" className="secondary" onClick={() => void saveAutoTagRules()}>
              <Icon name="check" size={15} />
              save rules
            </button>
          </div>

          {error ? (
            <p className="error" role="alert">
              {error}
            </p>
          ) : null}
          {notice ? (
            <p className="notice" role="status">
              {notice}
            </p>
          ) : null}
        </section>
      ) : view === "search" ? (
        <section className="view view--search" aria-label="Search your pond">
          <div className="search-bar">
            <Icon name="search" size={16} />
            <input
              ref={searchInputRef}
              className="search-input"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder={`search ${totalDrops} drops…`}
              aria-label="Search your pond"
              autoComplete="off"
              spellCheck={false}
            />
            {searchQuery ? (
              <button
                type="button"
                className="search-clear"
                onClick={() => {
                  setSearchQuery("");
                  setHighlighted(0);
                  searchInputRef.current?.focus();
                }}
                aria-label="Clear search"
                title="Clear search"
              >
                <Icon name="close" size={14} />
              </button>
            ) : null}
          </div>

          {removed?.source === "search" ? (
            <div className="undo-bar" role="status">
              <span>removed from your pond</span>
              <button
                type="button"
                className="undo-action"
                onClick={() => void restoreRemoved()}
                disabled={busy !== null}
              >
                <Icon name="undo" size={13} />
                {busy === "restore" ? "restoring…" : "undo"}
              </button>
            </div>
          ) : null}
          {error ? (
            <p className="error search-error" role="alert">
              {error}
            </p>
          ) : null}

          <ul className="search-list">
            {searchResults.map((pin, index) => (
              <li
                key={pin.id}
                className={`result${index === highlighted ? " result--active" : ""}`}
              >
                <button
                  type="button"
                  className="result-main"
                  onClick={() => openPin(pin)}
                  onMouseEnter={() => setHighlighted(index)}
                >
                  <span className="result-title">{pin.title || pin.domain || pin.url}</span>
                  <span className="result-meta">
                    {pin.domain || hostOf(pin.url)} · {formatRelativeTime(pin.createdAt)}
                  </span>
                  {pin.tags.length ? (
                    <span className="result-tags">
                      {pin.tags.slice(0, 3).map((tag) => (
                        <span className="result-tag" key={tag}>
                          #{tag}
                        </span>
                      ))}
                    </span>
                  ) : null}
                </button>
                <button
                  type="button"
                  className="result-delete"
                  onClick={() => void deleteSearchPin(pin)}
                  disabled={deletingId === pin.id}
                  aria-label={`Delete ${pin.title || "drop"}`}
                  title="Delete drop"
                >
                  <Icon name="trash" size={15} />
                </button>
              </li>
            ))}
            {!searchLoading && searchResults.length === 0 ? (
              <li className="search-empty">
                {searchQuery.trim() ? "no matching drops" : "your pond is empty"}
              </li>
            ) : null}
          </ul>

          <div className="search-footer">
            <span className="search-count">
              {searchResults.length > 0
                ? `${searchResults.length} of ${searchTotal}`
                : searchLoading
                  ? "searching…"
                  : "no matching drops"}
            </span>
            <button type="button" className="text-button" onClick={openWall}>
              open full pond
            </button>
          </div>
        </section>
      ) : receipt ? (
        <section
          className="view view--receipt"
          aria-label={receipt.updated ? "Updated" : "Saved"}
        >
          <div className="saved" role="status">
            <span className="saved-check">
              <Icon name="check" size={26} play="once" />
            </span>
            <h1 className="saved-title">{receipt.updated ? "updated" : "saved"}</h1>
            <p className="saved-page">{receipt.pin.title || tab?.title || "this page"}</p>
            <p className="saved-domain">
              {hostOf(receipt.pin.url || tab?.url || "") || domain}
            </p>
            {receipt.pin.tags.length ? (
              <ul className="saved-tags" aria-label="Tags">
                {receipt.pin.tags.map((tag) => (
                  <li className="tag" key={tag}>
                    {tag}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>

          <p
            className={`sync-pill${receipt.syncError ? " sync-pill--error" : ""}`}
            title={receipt.syncError}
          >
            <span
              className="status-dot status-dot--tiny"
              data-state={receipt.syncError ? "error" : headerDot}
              aria-hidden="true"
            />
            {receipt.syncError ? `sync failed: ${receipt.syncError}` : syncSummary}
          </p>

          {receiptRelated.length > 0 ? (
            <div className="related">
              <h2 className="group-title">related in your pond</h2>
              <ul className="related-list">
                {receiptRelated.map((pin) => (
                  <li key={pin.id}>
                    <button
                      type="button"
                      className="related-item"
                      onClick={() => openPin(pin)}
                      title={pin.url}
                    >
                      <span className="related-main">
                        <span className="related-title">
                          {pin.title || pin.domain || pin.url}
                        </span>
                        <span className="related-meta">
                          {hostOf(pin.url)} · {formatRelativeTime(pin.createdAt)}
                        </span>
                      </span>
                      <Icon name="external" size={14} />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <div className="actions">
            {error ? (
              <p className="error" role="alert">
                {error}
              </p>
            ) : null}
            <button type="button" className="primary" onClick={openWall}>
              <Icon name="external" size={16} />
              open your pond
            </button>
            <button
              type="button"
              className="secondary"
              onClick={editSaved}
              disabled={saving || busy !== null}
            >
              edit
            </button>
            <button
              type="button"
              className="undo-link"
              onClick={() => void removeFromReceipt()}
              disabled={saving || busy !== null}
            >
              <Icon name="undo" size={13} />
              {busy === "remove" ? "removing…" : "undo"}
            </button>
          </div>
        </section>
      ) : (
        <section className="view view--drop" aria-label="Drop this page">
          <div className="page">
            <p className="domain">
              {domain || (hydrated ? "unsupported page" : "loading")}
            </p>
            <h1 className="page-title">
              {tab ? tab.title || "Untitled page" : "Loading…"}
            </h1>
            <p className="page-url" title={tab?.url}>
              {tab?.url ?? ""}
            </p>
          </div>

          {existingPin ? (
            <div className="existing-bar">
              <span className="existing-text">
                in your pond · {formatRelativeTime(existingPin.createdAt)}
              </span>
              <button
                type="button"
                className="text-button text-button--quiet"
                onClick={() => void removeExisting()}
                disabled={busy !== null}
              >
                remove
              </button>
            </div>
          ) : null}

          {removed?.source === "drop" ? (
            <div className="undo-bar" role="status">
              <span>removed from your pond</span>
              <button
                type="button"
                className="undo-action"
                onClick={() => void restoreRemoved()}
                disabled={busy !== null}
              >
                <Icon name="undo" size={13} />
                {busy === "restore" ? "restoring…" : "undo"}
              </button>
            </div>
          ) : null}

          {!existingPin && selection ? (
            <blockquote className="selection-quote">{selection}</blockquote>
          ) : null}

          <div className="read-later-row">
            <button
              type="button"
              className={`unread-toggle${unread ? " unread-toggle--on" : ""}`}
              aria-pressed={unread}
              onClick={() => setUnread((value) => !value)}
              title={unread ? "Saved to read later" : "Save to read later"}
            >
              <span className="unread-toggle-mark" aria-hidden="true" />
              {unread ? "read later · on" : "read later"}
            </button>
          </div>

          <div className="tags-editor">
            {tags.map((tag) => (
              <span className="tag-chip" key={tag}>
                <span className="tag-chip-text">{tag}</span>
                <button
                  type="button"
                  className="tag-chip-remove"
                  onClick={() => removeTag(tag)}
                  aria-label={`Remove tag ${tag}`}
                  title={`Remove ${tag}`}
                >
                  ×
                </button>
              </span>
            ))}
            <input
              className="tag-input"
              value={tagInput}
              onChange={(event) => setTagInput(event.target.value)}
              onKeyDown={handleTagKeyDown}
              onBlur={() => {
                if (tagInput.trim()) addTags(tagInput);
              }}
              placeholder="+ tag"
              aria-label="Add a tag"
              autoComplete="off"
              spellCheck={false}
            />
          </div>

          <div className="rule" />

          <div className="note">
            <button
              type="button"
              className="note-toggle"
              aria-expanded={noteOpen}
              aria-controls="note-field"
              onClick={() => setNoteOpen((open) => !open)}
            >
              <span className="note-sign" aria-hidden="true">
                {noteOpen ? "−" : "+"}
              </span>
              {noteOpen ? "hide note" : "add a note"}
            </button>
            {noteOpen ? (
              <textarea
                id="note-field"
                className="note-field"
                rows={2}
                value={note}
                onChange={(event) => setNote(event.target.value)}
                placeholder="why this one?"
              />
            ) : null}
          </div>

          {xBookmarks ? (
            <div className="import-card" aria-label="Import X bookmarks">
              <div className="import-head">
                <label className="field-label" htmlFor="import-limit">
                  import the latest
                </label>
                <div className="import-row">
                  <input
                    id="import-limit"
                    className="url-field import-limit"
                    inputMode="numeric"
                    value={importLimit}
                    onChange={(event) =>
                      setImportLimit(event.target.value.replace(/\D/g, "").slice(0, 4))
                    }
                    disabled={importing}
                  />
                  <span className="field-label">bookmarks</span>
                </div>
              </div>
              <button
                type="button"
                className="secondary import-button"
                onClick={() => void importBookmarks()}
                disabled={importing || !tab?.id}
              >
                <Icon name="drop" size={15} />
                {importing ? "importing…" : "import bookmarks"}
              </button>
              {importing ? (
                <div className="import-progress">
                  <p className="progress-text">
                    collected {progressFound} / {progressLimit} bookmarks…
                  </p>
                  <div
                    className="progress-track"
                    role="progressbar"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={progressPct}
                  >
                    <span className="progress-fill" style={{ width: `${progressPct}%` }} />
                  </div>
                  <p className="hint">
                    Keep this tab open while it scrolls. You can close this popup.
                  </p>
                </div>
              ) : null}
              {importResult ? (
                <p className={importResult.ok ? "notice notice--left" : "error"} role="status">
                  {importSummary(importResult)}
                </p>
              ) : null}
            </div>
          ) : null}

          {existingPin && relatedPins.length > 0 ? (
            <div className="related">
              <h2 className="group-title">related in your pond</h2>
              <ul className="related-list">
                {relatedPins.slice(0, 3).map((pin) => (
                  <li key={pin.id}>
                    <button
                      type="button"
                      className="related-item"
                      onClick={() => openPin(pin)}
                      title={pin.url}
                    >
                      <span className="related-main">
                        <span className="related-title">
                          {pin.title || pin.domain || pin.url}
                        </span>
                        <span className="related-meta">
                          {hostOf(pin.url)} · {formatRelativeTime(pin.createdAt)}
                        </span>
                      </span>
                      <Icon name="external" size={14} />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <div className="actions">
            {error ? (
              <p className="error" role="alert">
                {error}
              </p>
            ) : null}
            {!savable && hydrated ? <p className="hint">This page cannot be dropped.</p> : null}
            {existingPin ? (
              edited ? (
                <button
                  type="button"
                  className="primary"
                  onClick={() => void updateExisting()}
                  disabled={saving || busy !== null}
                >
                  <Icon name="check" size={17} />
                  {saving ? "saving…" : "save changes"}
                </button>
              ) : (
                <button type="button" className="primary" onClick={openWall}>
                  <Icon name="external" size={16} />
                  open your pond
                </button>
              )
            ) : (
              <button
                type="button"
                className="primary"
                onClick={() => void capturePage()}
                disabled={saving || busy !== null || !savable}
              >
                <Icon name="drop" size={17} />
                {saving ? "saving…" : "save this page"}
              </button>
            )}
            {existingPin ? (
              <button
                type="button"
                className="secondary"
                onClick={() => void capturePage()}
                disabled={saving || busy !== null || !savable}
              >
                <Icon name="sync" size={15} />
                re-capture
              </button>
            ) : (
              <button type="button" className="secondary" onClick={openWall}>
                <Icon name="external" size={15} />
                open your pond
              </button>
            )}
          </div>
        </section>
      )}

      <footer className="shortcut-footer" aria-hidden="true">
        {IS_MAC ? "⌘⇧S to drop" : "Ctrl+Shift+S to drop"}
      </footer>
    </main>
  );
}

export default App;
