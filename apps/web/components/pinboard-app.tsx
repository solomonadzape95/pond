"use client";

import { useLiveQuery } from "dexie-react-hooks";
import { Plus, Puzzle } from "lucide-react";
import Link from "next/link";
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import {
  activePond,
  archivePond,
  bulkUpdatePins,
  bundleFromSearch,
  canonicalizeUrl,
  createPinboardDb,
  createPondStore,
  createSearchIndex,
  deletePondData,
  deleteTagFromStore,
  deriveEncryptionKey,
  detachPondData,
  embedPin,
  EMBEDDING_MODEL,
  emptyRegistry,
  enrichPin,
  enrichPins,
  isHttpUrl,
  isSyncClientError,
  LEGACY_POND_ID,
  linkPond as linkPondInRegistry,
  makePin,
  matchAutoTagRules,
  mergeLocalIntoPond,
  removePond,
  renameTagInStore,
  restoreBoardIdentity,
  searchPins,
  SEMANTIC_MODEL,
  setActivePond,
  syncStore,
  syncStoreWithAuth,
  touch,
  unarchivePond,
  type BoardIdentity,
  type ImportedBookmark,
  type LocalPin,
  type Pin,
  type Pond,
  type PondRegistry,
  type SavedBundle,
} from "@pinboard/core";
import { useDocumentTitle } from "@/lib/client/app-name";
import {
  ApiError,
  deleteAccount,
  exportAccount,
  getAccountPond,
  listPondKeys,
  type AccountPond,
} from "@/lib/client/api";
import { authClient, useSession } from "@/lib/client/auth-client";
import {
  claimLegacyPond,
  createPondKey,
  deleteLocalPondKeys,
  ensureAccountPond,
  PondFlowError,
  unlockPond,
  unlockWithRecovery,
  type CreatedPondKey,
} from "@/lib/client/pond-flow";
import {
  addPasskeyWrap,
  hasPasskeyWraps,
  PasskeyError,
  passkeysAvailable,
  unlockWithPasskey,
} from "@/lib/client/passkey-wrap";
import { useAutoSync } from "@/lib/client/auto-sync";
import {
  resumeSmartSearch,
  setSmartSearch,
  useSmartSearchChoice,
  useSmartSearchStatus,
} from "@/lib/client/semantic";
import { useQueryVector, useSemanticUpgrade } from "@/lib/client/semantic-upgrade";
import { useExtensionBridge } from "@/lib/client/extension";
import { connectExtensionBridge } from "@/lib/client/extension-bridge";
import { relativeTime } from "@/lib/client/format";
import { createLocalPond, loadOrNull, writeRegistry } from "@/lib/client/pond-registry";
import { clearSyncCode, loadSyncCode, saveSyncCode } from "@/lib/client/storage";
import {
  removeBundle,
  saveBundle,
  setAutoTagRules,
  useAutoTagRules,
  useBundles,
} from "@/lib/client/user-prefs";
import { AnimatedIcon } from "./animated-icon";
import { DropCard } from "./drop-card";
import { DropLinkForm, type DropLinkInput } from "./drop-link-form";
import { DropSheet, type DropSheetUpdate } from "./drop-sheet";
import { ExtensionDialog } from "./extension-dialog";
import { HeroField } from "./hero-field";
import { LandingView, type AvailableAuthProviders } from "./landing-view";
import { PondBrowse, type BulkAction } from "./pond-browse";
import { PondSearch } from "./pond-search";
import { ProfileView } from "./profile-view";
import { RecoveryCodeDialog } from "./recovery-code-dialog";
import { RecoveryUnlockDialog } from "./recovery-unlock-dialog";
import { Wordmark } from "./wordmark";
import styles from "./pinboard-app.module.css";

type AuthProvider = "google" | "github";
type SyncState = "off" | "idle" | "syncing" | "error";
type View = "home" | "profile";

type Flash = {
  id: number;
  kind: "note" | "error";
  text: string;
  undo?: () => void;
};

type UpgradeMergeState = {
  mode: "upgrade";
  local: Pond;
  localCount: number;
  busy: boolean;
  error: string | null;
};

type MergeIntoState = {
  mode: "merge";
  local: Pond;
  localCount: number;
  remote: AccountPond;
  synced: Pond;
  busy: boolean;
  error: string | null;
};

type MergeState = UpgradeMergeState | MergeIntoState;

type UnlockRequest = {
  pond: Pond;
  boardId: string;
  /** Set when a merge choice opened the unlock dialog. */
  merge?: MergeIntoState;
};

type Unlocked = {
  pondId: string;
  dek: string;
};

type RecoveryNotice = {
  code: string;
  dek: string;
  pondId: string;
  sealed: boolean;
};

type SyncedPond = Pond & {
  link: {
    mode: "synced";
    boardId: string;
    ownerUserId?: string;
  };
};

type AccountPondEntry = Pond & {
  link: {
    mode: "synced";
    boardId: string;
    ownerUserId: string;
  };
};

type EnsuredSynced = {
  registry: PondRegistry;
  pond: Pond;
};

type SyncFailure = {
  message: string;
  stop: boolean;
  auth: boolean;
};

const countText = (count: number): string => `${count} ${count === 1 ? "drop" : "drops"}`;

const normalizeTagList = (tags: readonly string[] | undefined): string[] => {
  if (!tags) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of tags) {
    if (typeof raw !== "string") continue;
    const tag = raw.trim().toLowerCase().replace(/\s+/g, " ");
    if (!tag || seen.has(tag)) continue;
    seen.add(tag);
    result.push(tag);
  }
  return result;
};

const mergeTagLists = (...lists: Array<readonly string[] | undefined>): string[] =>
  normalizeTagList(lists.flatMap((list) => list ?? []));

const sameTagList = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((tag, index) => tag === b[index]);

/**
 * Re-enriches an edited pin. A semantic vector is kept only when the text it
 * was built from did not change; otherwise the hash vector is recomputed.
 */
const finalizeEditedPin = (existing: LocalPin, candidate: LocalPin): LocalPin => {
  const contentUnchanged =
    candidate.title === existing.title &&
    (candidate.note ?? "") === (existing.note ?? "") &&
    sameTagList(normalizeTagList(candidate.tags), normalizeTagList(existing.tags));
  const enriched = enrichPin({ ...candidate, dirty: 1 });
  if (
    contentUnchanged &&
    existing.embeddingModel === SEMANTIC_MODEL &&
    existing.embedding &&
    existing.embedding.length > 0
  ) {
    return {
      ...enriched,
      embedding: existing.embedding,
      embeddingModel: SEMANTIC_MODEL,
      dirty: 1,
    };
  }
  return {
    ...enriched,
    embedding: embedPin(enriched),
    embeddingModel: EMBEDDING_MODEL,
    dirty: 1,
  };
};

const firstHttpUrl = (value: string | null | undefined): string => {
  if (!value) return "";
  const match = value.match(/https?:\/\/[^\s<>"']+/i);
  if (!match) return "";
  const candidate = match[0].replace(/[),.;:!?\]}]+$/g, "");
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") return candidate;
  } catch {
    // Malformed links leave the form empty for the user to paste one.
  }
  return "";
};

const isAccountPond = (pond: Pond | null | undefined): pond is AccountPondEntry =>
  Boolean(
    pond &&
      pond.link.mode === "synced" &&
      typeof pond.link.ownerUserId === "string" &&
      pond.link.ownerUserId.length > 0,
  );

const isLegacyPond = (pond: Pond | null | undefined): pond is SyncedPond =>
  Boolean(pond && pond.link.mode === "synced" && !pond.link.ownerUserId);

const activateInRegistry = (registry: PondRegistry, pondId: string): PondRegistry => {
  const pond = registry.ponds.find((item) => item.id === pondId);
  if (!pond) throw new Error("That pond is not in this browser's registry.");
  const unarchived = pond.archivedAt ? unarchivePond(registry, pondId) : registry;
  return setActivePond(unarchived, pondId);
};

/**
 * Materializes the signed-in account's server pond as a registry `Pond`.
 * Existing entries keep their local id and pins; only the link is normalized.
 */
const ensureSyncedEntry = (
  registry: PondRegistry,
  remote: AccountPond,
  userId: string,
): EnsuredSynced => {
  const existing = registry.ponds.find(
    (pond) => pond.link.mode === "synced" && pond.link.boardId === remote.id,
  );

  if (existing) {
    if (existing.link.mode !== "synced") throw new Error("Invalid pond link.");
    if (!existing.link.ownerUserId) {
      // A synced entry without an owner is a legacy sync-code pond. Its key is
      // derived from the code, not from the account's wrapped DEK, so adopting
      // it here would risk syncing the same board with two different keys.
      throw new Error(
        "This pond uses a sync code for the same pond as your account. Move it into your account from settings.",
      );
    }
    if (existing.link.ownerUserId !== userId) {
      throw new Error("This pond belongs to a different account.");
    }

    return { registry, pond: existing };
  }

  const pond: Pond = {
    id: globalThis.crypto.randomUUID(),
    name: remote.name?.trim() || "Synced pond",
    createdAt: Date.now(),
    link: { mode: "synced", boardId: remote.id, ownerUserId: userId },
  };
  return {
    registry: { ...registry, ponds: [...registry.ponds, pond] },
    pond,
  };
};

const classifySyncError = (error: unknown): SyncFailure => {
  if (isSyncClientError(error)) {
    switch (error.code) {
      case "unauthorized":
        return {
          message: "Sign in again to sync this pond. Your local drops are safe.",
          stop: true,
          auth: true,
        };
      case "forbidden":
        return {
          message: "This account cannot sync this pond. Your local drops are safe.",
          stop: true,
          auth: false,
        };
      case "revoked":
        return {
          message: "This browser was signed out. Sign in again to sync.",
          stop: true,
          auth: true,
        };
      case "min-seq":
        return {
          message: "Sync paused because this browser is ahead of the server. Your drops are safe.",
          stop: true,
          auth: false,
        };
      case "network":
        return {
          message: "You're offline. Your drops are safe and will sync when you're back.",
          stop: false,
          auth: false,
        };
      case "unknown":
        if (error.quotaExceeded) {
          return {
            message: "This pond is full. Your local drops are still here.",
            stop: true,
            auth: false,
          };
        }
        return error.retryable
          ? {
              message: "Sync is busy. Your local drops are safe; it will retry.",
              stop: false,
              auth: false,
            }
          : {
              message: "Sync failed. Your local drops are safe.",
              stop: true,
              auth: false,
            };
    }
  }

  return {
    message: "Sync failed. Your local drops are safe.",
    stop: true,
    auth: false,
  };
};

const safeMessage = (error: unknown, fallback: string): string => {
  if (error instanceof PondFlowError) return error.message;
  if (error instanceof ApiError) return error.message;
  return fallback;
};

const readAuthError = (result: { error?: unknown }): string | null => {
  const error = result.error;
  if (!error) return null;
  if (typeof error === "string" && error.trim()) return error;
  if (typeof error === "object" && error !== null && "message" in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message.trim()) return message;
  }
  return "The account request could not be completed.";
};

export const PinboardApp = () => {
  useDocumentTitle();

  const db = useMemo(() => createPinboardDb("pinboard-web"), []);
  const { data: session, isPending: sessionPending, refetch: refetchSession } = useSession();

  const [registry, setRegistry] = useState<PondRegistry | null>(null);
  const registryRef = useRef<PondRegistry | null>(null);
  const [booting, setBooting] = useState(true);
  const [identity, setIdentity] = useState<BoardIdentity | null>(null);
  const identityRef = useRef<BoardIdentity | null>(null);
  const [unlocked, setUnlocked] = useState<Unlocked | null>(null);
  const unlockedRef = useRef<Unlocked | null>(null);
  const [view, setView] = useState<View>("home");
  const [syncState, setSyncState] = useState<SyncState>("off");
  const [syncError, setSyncError] = useState<string | null>(null);
  const [lastSync, setLastSync] = useState<number | null>(null);
  const [query, setQuery] = useState("");
  const [activePinId, setActivePinId] = useState<string | null>(null);
  const [dropOpen, setDropOpen] = useState(false);
  const [dropInitial, setDropInitial] = useState({ url: "", title: "", note: "" });
  const [extensionOpen, setExtensionOpen] = useState(false);
  const [mergeState, setMergeState] = useState<MergeState | null>(null);
  const autoSync = useAutoSync();
  const autoTagRules = useAutoTagRules();
  const bundles = useBundles();
  const extension = useExtensionBridge();
  // True when the user pressed sync; overrides "sync automatically: off".
  const explicitSyncRef = useRef(false);
  // Resolves a pending link/merge without a dialog (one pond per person).
  const mergeRunnerRef = useRef<(dialog: MergeState) => void>(() => undefined);
  const [unlockRequest, setUnlockRequest] = useState<UnlockRequest | null>(null);
  const [unlockBusy, setUnlockBusy] = useState(false);
  const [unlockError, setUnlockError] = useState<string | null>(null);
  const [recoveryNotice, setRecoveryNotice] = useState<RecoveryNotice | null>(null);
  const [keyWarning, setKeyWarning] = useState<string | null>(null);
  const [flash, setFlash] = useState<Flash | null>(null);
  const [accountFlowBusy, setAccountFlowBusy] = useState(false);
  const [accountFlowError, setAccountFlowError] = useState<string | null>(null);
  const [flowSessionId, setFlowSessionId] = useState<string | null>(null);
  const [showLanding, setShowLanding] = useState(false);
  const [landingNotice, setLandingNotice] = useState<string | null>(null);
  const [availableProviders, setAvailableProviders] = useState<
    AvailableAuthProviders | undefined
  >(undefined);

  const syncInFlightRef = useRef<string | null>(null);
  const syncStoppedRef = useRef<string | null>(null);
  const accountFlowBusyRef = useRef(false);
  const accountFlowSessionRef = useRef<string | null>(null);
  const unlockingRef = useRef<string | null>(null);
  const unlockDismissedRef = useRef<string | null>(null);
  const activeIdRef = useRef<string | null>(null);

  const active = activePond(registry);
  const activeId = active?.id ?? null;
  const store = useMemo(
    () => (activeId ? createPondStore(db, activeId) : null),
    [db, activeId],
  );
  const pins = useLiveQuery(
    () => (store ? store.all() : Promise.resolve([] as LocalPin[])),
    [store],
    [] as LocalPin[],
  );

  useEffect(() => {
    activeIdRef.current = activeId;
  }, [activeId]);

  // Load which sign-in methods this deployment actually supports once.
  useEffect(() => {
    let cancelled = false;
    fetch("/api/auth/providers")
      .then((response) => (response.ok ? response.json() : null))
      .then((data: unknown) => {
        if (cancelled) return;
        if (!data || typeof data !== "object") {
          setAvailableProviders({ google: false, github: false, emailDelivery: false });
          return;
        }
        const record = data as Record<string, unknown>;
        setAvailableProviders({
          google: record.google === true,
          github: record.github === true,
          emailDelivery: record.emailDelivery === true,
        });
      })
      .catch(() => {
        if (!cancelled) {
          setAvailableProviders({ google: false, github: false, emailDelivery: false });
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const rememberIdentity = useCallback((next: BoardIdentity | null) => {
    identityRef.current = next;
    setIdentity(next);
  }, []);

  const rememberUnlocked = useCallback((next: Unlocked | null) => {
    unlockedRef.current = next;
    setUnlocked(next);
  }, []);

  const persistRegistry = useCallback(async (next: PondRegistry) => {
    await writeRegistry(next);
    registryRef.current = next;
    activeIdRef.current = activePond(next)?.id ?? null;
    setRegistry(next);
  }, []);

  const showFlash = useCallback(
    (text: string, kind: Flash["kind"] = "note", undo?: () => void) => {
      setFlash({ id: Date.now(), kind, text, ...(undo ? { undo } : {}) });
    },
    [],
  );

  const openDropForm = useCallback(
    (initial?: Partial<{ url: string; title: string; note: string }>) => {
      setDropInitial({
        url: initial?.url ?? "",
        title: initial?.title ?? "",
        note: initial?.note ?? "",
      });
      setDropOpen(true);
    },
    [],
  );

  const resetPanels = useCallback(() => {
    setQuery("");
    setActivePinId(null);
    setDropOpen(false);
  }, []);

  const go = useCallback((next: View) => {
    setView(next);
    const nextHash = next === "home" ? "" : `#${next}`;
    window.history.replaceState(null, "", `${window.location.pathname}${nextHash}`);
    window.scrollTo({ top: 0 });
  }, []);

  // -------------------------------------------------------------------------
  // Boot
  // -------------------------------------------------------------------------

  useEffect(() => {
    let cancelled = false;

    void (async () => {
      let loaded: PondRegistry | null = null;
      try {
        loaded = await loadOrNull();
      } catch {
        loaded = null;
      }
      if (cancelled) return;

      let initialIdentity: BoardIdentity | null = null;
      const initialActive = activePond(loaded);
      if (isLegacyPond(initialActive)) {
        const code = loadSyncCode();
        if (code) {
          try {
            const restored = await restoreBoardIdentity(code);
            if (restored.boardId === initialActive.link.boardId) initialIdentity = restored;
          } catch {
            // A missing or malformed legacy code leaves the pond locked; the
            // landing screen can import a valid code without touching pins.
          }
        }
      }
      if (cancelled) return;

      registryRef.current = loaded;
      identityRef.current = initialIdentity;
      activeIdRef.current = initialActive?.id ?? null;
      setRegistry(loaded);
      setIdentity(initialIdentity);
      setBooting(false);
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  // PWA share target: a shared link arrives as query params. Prefill the drop
  // form once on mount, then strip the share params from the address bar.
  const shareHandledRef = useRef(false);
  useEffect(() => {
    if (shareHandledRef.current) return;
    shareHandledRef.current = true;

    const params = new URLSearchParams(window.location.search);
    const initialQuery = (params.get("q") ?? "").trim();
    const hasShare =
      params.has("share_url") || params.has("share_title") || params.has("share_text");
    if (!hasShare && !initialQuery) return;

    if (initialQuery) {
      queueMicrotask(() => setQuery(initialQuery));
      params.delete("q");
    }

    if (hasShare) {
      const shareUrl = params.get("share_url");
      const shareTitle = (params.get("share_title") ?? "").trim();
      const shareText = (params.get("share_text") ?? "").trim();
      const url = firstHttpUrl(shareUrl) || firstHttpUrl(shareText);
      const note = shareText && shareText !== url ? shareText : "";
      if (url || shareTitle || shareText) {
        queueMicrotask(() => {
          openDropForm({ url, title: shareTitle, note });
        });
      }
      for (const key of ["share_url", "share_title", "share_text"]) params.delete(key);
    }

    const search = params.toString();
    window.history.replaceState(
      null,
      "",
      `${window.location.pathname}${search ? `?${search}` : ""}${window.location.hash}`,
    );
  }, [openDropForm]);

  // -------------------------------------------------------------------------
  // Legacy sync-code identity
  // -------------------------------------------------------------------------

  useEffect(() => {
    if (!active || active.link.mode !== "synced" || active.link.ownerUserId) return;

    const boardId = active.link.boardId;
    if (identityRef.current?.boardId === boardId) return;

    const code = loadSyncCode();
    if (!code) return;

    let cancelled = false;
    void restoreBoardIdentity(code)
      .then((restored) => {
        if (!cancelled) rememberIdentity(restored.boardId === boardId ? restored : null);
      })
      .catch(() => {
        if (!cancelled) rememberIdentity(null);
      });

    return () => {
      cancelled = true;
    };
  }, [active, rememberIdentity]);

  // -------------------------------------------------------------------------
  // Sync transport
  // -------------------------------------------------------------------------

  const syncPond = useCallback(
    async (
      pond: Pond,
      credentials: { dek?: string; identity?: BoardIdentity },
    ): Promise<void> => {
      if (pond.link.mode !== "synced") return;
      if (syncInFlightRef.current) return;

      syncInFlightRef.current = pond.id;
      if (activeIdRef.current === pond.id) {
        setSyncState("syncing");
        setSyncError(null);
      }

      try {
        const pondStore = createPondStore(db, pond.id);
        const storedBoard = await pondStore.metaGet<string>("boardId");
        if (storedBoard && storedBoard !== pond.link.boardId) {
          throw new Error(
            "This browser's pond doesn't match the server. Sync stopped to keep your drops safe.",
          );
        }

        if (pond.link.ownerUserId) {
          if (!credentials.dek) throw new Error("Pond key is locked.");
          const boardId = pond.link.boardId;
          const encryptionKey = await deriveEncryptionKey(credentials.dek, boardId);
          await syncStoreWithAuth(
            pondStore,
            { mode: "session", boardId },
            window.location.origin,
            encryptionKey,
          );
          await enrichPins(pondStore);
          await syncStoreWithAuth(
            pondStore,
            { mode: "session", boardId },
            window.location.origin,
            encryptionKey,
          );
        } else {
          if (!credentials.identity || credentials.identity.boardId !== pond.link.boardId) {
            throw new Error("Legacy sync code is missing.");
          }
          await syncStore(pondStore, credentials.identity, window.location.origin);
          await enrichPins(pondStore);
          await syncStore(pondStore, credentials.identity, window.location.origin);
        }

        if (activeIdRef.current === pond.id) {
          setLastSync(Date.now());
          setSyncState("idle");
          setSyncError(null);
        }
      } catch (cause) {
        const failure = classifySyncError(cause);
        if (activeIdRef.current === pond.id) {
          setSyncState("error");
          setSyncError(failure.message);
          if (failure.stop) syncStoppedRef.current = pond.id;
        }
        if (failure.auth) void refetchSession();
      } finally {
        if (syncInFlightRef.current === pond.id) syncInFlightRef.current = null;
      }
    },
    [db, refetchSession],
  );

  const syncActiveIfReady = useCallback(async (): Promise<void> => {
    if (!active || active.link.mode !== "synced") return;

    if (active.link.ownerUserId) {
      if (active.link.ownerUserId !== session?.user.id) return;
      const current = unlockedRef.current;
      if (!current || current.pondId !== active.id) return;
      await syncPond(active, { dek: current.dek });
      return;
    }

    const currentIdentity = identityRef.current;
    if (!currentIdentity || currentIdentity.boardId !== active.link.boardId) return;
    await syncPond(active, { identity: currentIdentity });
  }, [active, session?.user.id, syncPond]);

  useEffect(() => {
    if (!active || active.link.mode !== "synced") return;

    if (sessionPending && active.link.ownerUserId) return;
    if (mergeState || unlockRequest || recoveryNotice) return;
    if (accountFlowBusy && active.link.ownerUserId) return;
    if (syncStoppedRef.current === active.id) return;
    if (!autoSync) return;

    const ready = active.link.ownerUserId
      ? Boolean(session) &&
        active.link.ownerUserId === session?.user.id &&
        unlocked?.pondId === active.id
      : Boolean(identity) && identity?.boardId === active.link.boardId;

    if (!ready) return;

    let cancelled = false;
    const run = () => {
      if (!cancelled) void syncActiveIfReady();
    };
    const kickoff = window.setTimeout(run, 0);
    const timer = window.setInterval(run, 30_000);
    const onVisible = () => {
      if (document.visibilityState === "visible") run();
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      cancelled = true;
      window.clearTimeout(kickoff);
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [
    active,
    session,
    sessionPending,
    unlocked,
    identity,
    mergeState,
    unlockRequest,
    recoveryNotice,
    accountFlowBusy,
    autoSync,
    syncActiveIfReady,
  ]);

  // -------------------------------------------------------------------------
  // Account unlock
  // -------------------------------------------------------------------------

  const unlockAccountPond = useCallback(
    async (pond: Pond, boardId: string): Promise<void> => {
      if (unlockingRef.current === pond.id) return;
      if (unlockedRef.current?.pondId === pond.id) return;
      if (unlockDismissedRef.current === `${pond.id}:${boardId}`) return;

      unlockingRef.current = pond.id;
      setUnlockError(null);

      try {
        const remote = await getAccountPond();
        if (!remote || remote.id !== boardId) {
          if (activeIdRef.current === pond.id) {
            setSyncError("The signed-in account does not own this pond.");
          }
          return;
        }

        const dek = await unlockPond(pond.id, boardId);
        if (dek) {
          rememberUnlocked({ pondId: pond.id, dek });
          setKeyWarning(null);
          setSyncError(null);
          return;
        }

        if (activeIdRef.current === pond.id) {
          setUnlockRequest({ pond, boardId });
        }
      } catch (cause) {
        if (cause instanceof ApiError && cause.status === 401) void refetchSession();
        if (activeIdRef.current === pond.id) {
          setSyncError(
            cause instanceof ApiError && cause.status === 401
              ? "Sign in again to unlock this pond."
              : safeMessage(cause, "Could not unlock this pond."),
          );
        }
      } finally {
        unlockingRef.current = null;
      }
    },
    [refetchSession, rememberUnlocked],
  );

  useEffect(() => {
    if (booting || sessionPending) return;
    if (!isAccountPond(active) || !session) return;
    if (accountFlowBusy || mergeState || unlockRequest || recoveryNotice) return;
    if (unlocked?.pondId === active.id) return;
    if (unlockDismissedRef.current === `${active.id}:${active.link.boardId}`) return;

    void unlockAccountPond(active, active.link.boardId);
  }, [
    booting,
    sessionPending,
    active,
    session,
    accountFlowBusy,
    mergeState,
    unlockRequest,
    recoveryNotice,
    unlocked,
    unlockAccountPond,
  ]);

  const manualUnlock = useCallback(() => {
    if (!isAccountPond(active)) return;
    unlockDismissedRef.current = null;
    syncStoppedRef.current = null;
    setUnlockError(null);
    void unlockAccountPond(active, active.link.boardId).then(() => {
      const current = unlockedRef.current;
      if (current?.pondId === active.id) void syncPond(active, { dek: current.dek });
    });
  }, [active, syncPond, unlockAccountPond]);

  const manualSync = useCallback(async (): Promise<void> => {
    if (!active || active.link.mode !== "synced") return;
    syncStoppedRef.current = null;
    unlockDismissedRef.current = null;

    if (active.link.ownerUserId) {
      if (active.link.ownerUserId !== session?.user.id) {
        setSyncError("Sign in with the account this pond belongs to.");
        return;
      }
      const current = unlockedRef.current;
      if (!current || current.pondId !== active.id) {
        await unlockAccountPond(active, active.link.boardId);
        return;
      }
      await syncPond(active, { dek: current.dek });
      return;
    }

    const currentIdentity = identityRef.current;
    if (!currentIdentity || currentIdentity.boardId !== active.link.boardId) return;
    await syncPond(active, { identity: currentIdentity });
  }, [active, session?.user.id, syncPond, unlockAccountPond]);

  // -------------------------------------------------------------------------
  // Account pond flow
  // -------------------------------------------------------------------------

  const hasActivePondKey = useCallback(async (boardId: string): Promise<boolean> => {
    const response = await listPondKeys();
    if (response.boardId !== boardId) {
      throw new Error("The account pond does not match this device pond.");
    }
    return response.keys.some((key) => key.version === 1 && key.revokedAt === null);
  }, []);

  const mintSyncedPondEntry = useCallback(
    async (
      base: PondRegistry,
      remote: AccountPond,
      userId: string,
      name: string,
    ): Promise<{ registry: PondRegistry; pond: Pond; recovery: CreatedPondKey | null }> => {
      const existing = base.ponds.find(
        (pond) => pond.link.mode === "synced" && pond.link.boardId === remote.id,
      );

      if (existing) {
        const ensured = ensureSyncedEntry(base, remote, userId);
        const hasKey = await hasActivePondKey(remote.id);
        if (!hasKey) {
          // Do not overwrite a device-sealed DEK. It may still decrypt records
          // whose server wraps were revoked.
          const sealed = await unlockPond(ensured.pond.id, remote.id);
          if (!sealed) {
            // No wrapped key and no local sealed key exists, so no ciphertext
            // can be read with an older key. Minting one here recovers a pond
            // whose key creation failed after the board row was created.
            const created = await createPondKey(remote.id, ensured.pond.id);
            return {
              registry: activateInRegistry(ensured.registry, ensured.pond.id),
              pond: ensured.pond,
              recovery: created,
            };
          }
        }
        return {
          registry: activateInRegistry(ensured.registry, ensured.pond.id),
          pond: ensured.pond,
          recovery: null,
        };
      }

      // A second tab may have minted the key while this tab was resolving the
      // account. Never mint a second DEK for an existing pond.
      const hasKey = await hasActivePondKey(remote.id);
      if (hasKey) {
        const ensured = ensureSyncedEntry(base, remote, userId);
        return {
          registry: activateInRegistry(ensured.registry, ensured.pond.id),
          pond: ensured.pond,
          recovery: null,
        };
      }

      const localPondId = globalThis.crypto.randomUUID();
      const created = await createPondKey(remote.id, localPondId);
      const pond: Pond = {
        id: localPondId,
        name: name.trim() || remote.name?.trim() || "Synced pond",
        createdAt: Date.now(),
        link: { mode: "synced", boardId: remote.id, ownerUserId: userId },
      };
      return {
        registry: {
          ...base,
          activePondId: localPondId,
          ponds: [...base.ponds, pond],
        },
        pond,
        recovery: created,
      };
    },
    [hasActivePondKey],
  );

  /** Records the pending link/merge and resolves it right away. */
  const offerMerge = useCallback((dialog: MergeState) => {
    setMergeState(dialog);
    mergeRunnerRef.current(dialog);
  }, []);

  const startAccountFlow = useCallback(
    async (userId: string): Promise<void> => {
      // Mark this session as handled before any await so the render gate can
      // distinguish an in-flight account bootstrap from an intentionally empty
      // registry (for example, after the user archives every pond).
      accountFlowSessionRef.current = userId;
      setFlowSessionId(userId);

      if (accountFlowBusyRef.current) return;

      const currentRegistry = registryRef.current;
      const currentActive = activePond(currentRegistry);

      // A legacy sync-code pond stays on its own path. Still materialize an
      // existing account pond (without activating it) so the switcher can reach
      // it; never start account sync on the legacy board.
      if (isLegacyPond(currentActive)) {
        try {
          const remote = await getAccountPond();
          if (remote && remote.id !== currentActive.link.boardId) {
            const base = currentRegistry ?? emptyRegistry();
            const ensured = ensureSyncedEntry(base, remote, userId);
            if (ensured.registry !== base) await persistRegistry(ensured.registry);
          }
        } catch {
          // The legacy pond keeps working even when the account lookup fails.
        }
        return;
      }

      if (isAccountPond(currentActive) && currentActive.link.ownerUserId !== userId) {
        // A different account is signing in. Drop the previous account's key
        // from memory; the sealed copies on disk are left untouched.
        rememberUnlocked(null);
      }

      accountFlowBusyRef.current = true;
      setAccountFlowBusy(true);
      setAccountFlowError(null);
      setUnlockRequest(null);
      setUnlockError(null);
      setSyncError(null);
      unlockDismissedRef.current = null;
      syncStoppedRef.current = null;

      try {
        const remote = await getAccountPond();

        if (!remote) {
          if (currentActive?.link.mode === "local") {
            const localStore = createPondStore(db, currentActive.id);
            const localPins = await localStore.all();
            offerMerge({
              mode: "upgrade",
              local: currentActive,
              localCount: localPins.filter((pin) => !pin.deleted).length,
              busy: false,
              error: null,
            });
            return;
          }

          if (isAccountPond(currentActive)) {
            setAccountFlowError(
              "We couldn't find your pond on the server. Your drops are still here.",
            );
            return;
          }

          // Local first: a signed-in user with no pond on this device and no
          // account pond gets a local pond. Nothing reaches the server until
          // they explicitly choose to sync it. Archived-only registries are
          // left alone so the user can restore a pond instead.
          if (currentRegistry && currentRegistry.ponds.length > 0) return;
          const next = await createLocalPond();
          await persistRegistry(next);
          resetPanels();
          const created = activePond(next);
          if (created) {
            offerMerge({
              mode: "upgrade",
              local: created,
              localCount: 0,
              busy: false,
              error: null,
            });
          }
          return;
        }

        const base = currentRegistry ?? emptyRegistry();

        if (currentActive?.link.mode === "local") {
          const ensured = ensureSyncedEntry(base, remote, userId);
          if (ensured.registry !== base) await persistRegistry(ensured.registry);
          const localStore = createPondStore(db, currentActive.id);
          const localPins = await localStore.all();
          offerMerge({
            mode: "merge",
            local: currentActive,
            localCount: localPins.filter((pin) => !pin.deleted).length,
            remote,
            synced: ensured.pond,
            busy: false,
            error: null,
          });
          return;
        }

        const previousActiveId = activeIdRef.current;
        const minted = await mintSyncedPondEntry(
          base,
          remote,
          userId,
          remote.name?.trim() || "Synced pond",
        );
        await persistRegistry(minted.registry);
        if (previousActiveId !== minted.pond.id) resetPanels();
        if (minted.recovery) {
          setRecoveryNotice({
            code: minted.recovery.recoveryCode,
            dek: minted.recovery.dek,
            pondId: minted.recovery.localPondId,
            sealed: minted.recovery.sealed,
          });
        }
      } catch (cause) {
        if (cause instanceof ApiError && cause.status === 401) {
          void refetchSession();
        }
        const message =
          cause instanceof ApiError && cause.status === 401
            ? "Sign in again to open your pond."
            : safeMessage(cause, "Couldn't open your pond.");
        if (activeIdRef.current) {
          showFlash(message, "error");
        } else {
          setAccountFlowError(message);
        }
      } finally {
        accountFlowBusyRef.current = false;
        setAccountFlowBusy(false);
      }
    },
    [
      offerMerge,
      db,
      mintSyncedPondEntry,
      persistRegistry,
      refetchSession,
      rememberUnlocked,
      resetPanels,
      showFlash,
    ],
  );

  // Account flow once per signed-in session. Explicit actions (profile "sync
  // this pond") call `startAccountFlow` directly even after this gate.
  useEffect(() => {
    if (booting || sessionPending) return;
    const userId = session?.user.id ?? null;
    if (!userId) {
      accountFlowSessionRef.current = null;
      return;
    }
    if (accountFlowSessionRef.current === userId) return;
    explicitSyncRef.current = false;
    void startAccountFlow(userId);
  }, [booting, sessionPending, session?.user.id, startAccountFlow]);

  useEffect(() => {
    if (!flash) return;
    const timer = window.setTimeout(() => setFlash(null), 7000);
    return () => window.clearTimeout(timer);
  }, [flash]);

  useEffect(() => {
    if (!landingNotice) return;
    const timer = window.setTimeout(() => setLandingNotice(null), 9000);
    return () => window.clearTimeout(timer);
  }, [landingNotice]);

  // -------------------------------------------------------------------------
  // Merge / upgrade choices
  // -------------------------------------------------------------------------

  const performMerge = useCallback(
    async (dek: string, dialog: MergeIntoState): Promise<void> => {
      setUnlockRequest(null);
      setMergeState({ ...dialog, busy: true, error: null });

      try {
        const source = createPondStore(db, dialog.local.id);
        const target = createPondStore(db, dialog.synced.id);
        const result = await mergeLocalIntoPond({
          source,
          target,
          targetBoardId: dialog.remote.id,
        });

        const current = registryRef.current;
        if (!current) throw new Error("The pond registry is unavailable.");

        let next = archivePond(current, dialog.local.id);
        next = unarchivePond(next, dialog.synced.id);
        next = setActivePond(next, dialog.synced.id);
        await persistRegistry(next);
        resetPanels();

        rememberUnlocked({ pondId: dialog.synced.id, dek });
        setMergeState(null);
        setView("home");
        showFlash(
          result.merged
            ? `merged ${countText(result.merged)} into the account pond.`
            : "the ponds were already in sync.",
        );
        await syncPond(dialog.synced, { dek });
      } catch (cause) {
        offerMerge({
          ...dialog,
          busy: false,
          error: safeMessage(cause, "Couldn't merge your drops."),
        });
      }
    },
    [offerMerge, db, persistRegistry, rememberUnlocked, resetPanels, showFlash, syncPond],
  );

  const chooseMerge = useCallback(
    async (dialog: MergeIntoState): Promise<void> => {
      setMergeState({ ...dialog, busy: true, error: null });
      try {
        const remote = await getAccountPond();
        if (!remote || remote.id !== dialog.remote.id) {
          offerMerge({
            ...dialog,
            busy: false,
            error: "Your pond changed in another tab. Refresh and try again.",
          });
          return;
        }

        const dek = await unlockPond(dialog.synced.id, dialog.remote.id);
        if (dek) {
          await performMerge(dek, dialog);
          return;
        }
        // Replace the merge dialog with the unlock dialog; the merge choice is
        // carried in the request so cancel can restore the choice screen.
        setMergeState(null);
        setUnlockRequest({
          pond: dialog.synced,
          boardId: dialog.remote.id,
          merge: dialog,
        });
      } catch (cause) {
        offerMerge({
          ...dialog,
          busy: false,
          error: safeMessage(cause, "Could not unlock the account pond."),
        });
      }
    },
    [offerMerge, performMerge],
  );

  const chooseUpgrade = useCallback(
    async (dialog: UpgradeMergeState, userId: string): Promise<void> => {
      setMergeState({ ...dialog, busy: true, error: null });

      try {
        const remote = await ensureAccountPond();
        const current = registryRef.current;
        if (!current) throw new Error("The pond registry is unavailable.");

        const existing = current.ponds.find(
          (pond) => pond.link.mode === "synced" && pond.link.boardId === remote.id,
        );
        if (existing) {
          const ensured = ensureSyncedEntry(current, remote, userId);
          const next = ensured.registry !== current ? ensured.registry : current;
          if (next !== current) await persistRegistry(next);
          offerMerge({
            mode: "merge",
            local: dialog.local,
            localCount: dialog.localCount,
            remote,
            synced: ensured.pond,
            busy: false,
            error: null,
          });
          return;
        }

        // Another tab may have already minted a key for this account pond.
        const hasKey = await hasActivePondKey(remote.id);
        if (hasKey) {
          const ensured = ensureSyncedEntry(current, remote, userId);
          if (ensured.registry !== current) await persistRegistry(ensured.registry);
          offerMerge({
            mode: "merge",
            local: dialog.local,
            localCount: dialog.localCount,
            remote,
            synced: ensured.pond,
            busy: false,
            error: null,
          });
          return;
        }

        // Re-key local pins to the account board's stable ids before enabling
        // sync. This keeps the same URL convergent across devices and is
        // idempotent for a local pond that was already upgraded.
        const localStore = createPondStore(db, dialog.local.id);
        await mergeLocalIntoPond({
          source: localStore,
          target: localStore,
          targetBoardId: remote.id,
        });

        const created = await createPondKey(remote.id, dialog.local.id);
        let next = linkPondInRegistry(current, dialog.local.id, {
          mode: "synced",
          boardId: remote.id,
          ownerUserId: userId,
        });
        next = setActivePond(next, dialog.local.id);
        await persistRegistry(next);
        setMergeState(null);
        setView("home");
        setRecoveryNotice({
          code: created.recoveryCode,
          dek: created.dek,
          pondId: created.localPondId,
          sealed: created.sealed,
        });
      } catch (cause) {
        offerMerge({
          ...dialog,
          busy: false,
          error: safeMessage(cause, "Couldn't sync your pond."),
        });
      }
    },
    [offerMerge, db, hasActivePondKey, persistRegistry],
  );

  // One pond per person: a pending link or merge runs automatically when
  // "sync automatically" is on or the user pressed sync. Errors become a
  // notice; the local drops are never touched until a merge succeeds.
  useEffect(() => {
    mergeRunnerRef.current = (dialog) => {
      if (dialog.busy) return;
      const userId = session?.user.id;
      if (dialog.error || !userId) {
        setMergeState(null);
        showFlash(dialog.error ?? "Sign in again to sync this pond.", "error");
        return;
      }
      if (!autoSync && !explicitSyncRef.current) {
        setMergeState(null);
        return;
      }
      if (dialog.mode === "upgrade") void chooseUpgrade(dialog, userId);
      else void chooseMerge(dialog);
    };
  }, [autoSync, chooseMerge, chooseUpgrade, session?.user.id, showFlash]);

  // -------------------------------------------------------------------------
  // Recovery
  // -------------------------------------------------------------------------

  // Offer passkey unlock only when the pond has a PRF wrap and the browser
  // has WebAuthn. The recovery code always stays available.
  const [passkeyUnlockFor, setPasskeyUnlockFor] = useState<string | null>(null);
  useEffect(() => {
    if (!unlockRequest || !passkeysAvailable()) return;
    let cancelled = false;
    const boardId = unlockRequest.boardId;
    void hasPasskeyWraps(boardId).then((available) => {
      if (!cancelled) setPasskeyUnlockFor(available ? boardId : null);
    });
    return () => {
      cancelled = true;
    };
  }, [unlockRequest]);

  const finishUnlock = useCallback(
    async (request: NonNullable<typeof unlockRequest>, dek: string): Promise<void> => {
      rememberUnlocked({ pondId: request.pond.id, dek });
      unlockDismissedRef.current = null;
      syncStoppedRef.current = null;
      setUnlockRequest(null);
      if (request.merge) {
        await performMerge(dek, request.merge);
        return;
      }
      if (activeIdRef.current === request.pond.id) {
        await syncPond(request.pond, { dek });
      }
    },
    [performMerge, rememberUnlocked, syncPond],
  );

  const handlePasskeyUnlock = useCallback(async (): Promise<void> => {
    const request = unlockRequest;
    if (!request) return;
    setUnlockError(null);
    const dek = await unlockWithPasskey(request.pond.id, request.boardId);
    await finishUnlock(request, dek);
  }, [finishUnlock, unlockRequest]);

  const sessionEmail = session?.user.email ?? null;
  const addPasskeyToActivePond = useCallback(async (): Promise<void> => {
    const pond = active;
    const current = unlockedRef.current;
    if (!isAccountPond(pond) || !current || current.pondId !== pond.id) {
      showFlash("Unlock this pond before adding a passkey.", "error");
      return;
    }
    try {
      await addPasskeyWrap(
        pond.link.boardId,
        current.dek,
        sessionEmail || pond.name.trim() || "pond",
      );
      showFlash("Passkey added. Use it to unlock your pond on other devices.");
    } catch (cause) {
      showFlash(
        cause instanceof PasskeyError ? cause.message : safeMessage(cause, "Could not add a passkey."),
        "error",
      );
    }
  }, [active, sessionEmail, showFlash]);

  const handleRecoveryUnlock = useCallback(
    async (code: string): Promise<void> => {
      const request = unlockRequest;
      if (!request) return;

      setUnlockBusy(true);
      setUnlockError(null);

      try {
        const dek = await unlockWithRecovery(request.pond.id, request.boardId, code);
        rememberUnlocked({ pondId: request.pond.id, dek });
        unlockDismissedRef.current = null;
        syncStoppedRef.current = null;
        setUnlockRequest(null);

        if (request.merge) {
          await performMerge(dek, request.merge);
          return;
        }

        if (activeIdRef.current === request.pond.id) {
          await syncPond(request.pond, { dek });
        }
      } catch (cause) {
        if (cause instanceof ApiError) {
          setUnlockError("Could not check the recovery code right now. Try again.");
        } else {
          setUnlockError(
            cause instanceof PondFlowError
              ? cause.message
              : "That recovery code did not unlock this pond.",
          );
        }
      } finally {
        setUnlockBusy(false);
      }
    },
    [performMerge, rememberUnlocked, syncPond, unlockRequest],
  );

  const cancelRecoveryUnlock = useCallback(() => {
    if (unlockBusy) return;
    const request = unlockRequest;
    setUnlockRequest(null);
    setUnlockError(null);
    if (!request) return;

    if (request.merge) {
      setMergeState(null);
      showFlash("Your drops are still here. Press sync and enter the recovery code to merge them.");
      return;
    }

    unlockDismissedRef.current = `${request.pond.id}:${request.boardId}`;
    showFlash("Your pond is still locked. Press sync to unlock it.", "error");
  }, [showFlash, unlockBusy, unlockRequest]);

  const handleRecoveryDone = useCallback(() => {
    const notice = recoveryNotice;
    if (!notice) return;

    // The code is shown once and discarded here; only the DEK stays in memory.
    setRecoveryNotice(null);
    rememberUnlocked({ pondId: notice.pondId, dek: notice.dek });
    unlockDismissedRef.current = null;

    if (!notice.sealed) {
      setKeyWarning(
        "This browser can't stay unlocked. Keep your recovery code handy for next time.",
      );
      showFlash(
        "This browser can't stay unlocked. Keep your recovery code handy for next time.",
        "error",
      );
    } else {
      setKeyWarning(null);
      showFlash("Your pond is unlocked on this browser.");
    }

    const pond = registryRef.current?.ponds.find((item) => item.id === notice.pondId);
    if (pond && pond.link.mode === "synced") {
      void syncPond(pond, { dek: notice.dek });
    }
  }, [recoveryNotice, rememberUnlocked, showFlash, syncPond]);

  // -------------------------------------------------------------------------
  // Pond switching and creation
  // -------------------------------------------------------------------------

  const handleCreateLocal = useCallback(async (): Promise<void> => {
    const next = await createLocalPond();
    registryRef.current = next;
    activeIdRef.current = activePond(next)?.id ?? null;
    setRegistry(next);
    rememberIdentity(null);
    setShowLanding(false);
    setLandingNotice(null);
    setAccountFlowError(null);
    setView("home");
    setSyncState("off");
    setSyncError(null);
    setLastSync(null);
    resetPanels();
  }, [rememberIdentity, resetPanels]);




  // -------------------------------------------------------------------------
  // Landing handlers
  // -------------------------------------------------------------------------

  const handleProviderAuth = useCallback(async (provider: AuthProvider): Promise<void> => {
    setLandingNotice(null);
    const result = await authClient.signIn.social({
      provider,
      callbackURL: window.location.href,
    });
    const message = readAuthError(result);
    if (message) throw new Error(message);
  }, []);

  const handleEmailAuth = useCallback(
    async (email: string, password: string): Promise<void> => {
      setLandingNotice(null);
      const result = await authClient.signIn.email({ email, password });
      const message = readAuthError(result);
      if (message) {
        if (/verif/i.test(message)) {
          setLandingNotice("Check your inbox and confirm your email, then sign in.");
        }
        throw new Error(message);
      }
      rememberUnlocked(null);
      await refetchSession();
    },
    [refetchSession, rememberUnlocked],
  );

  const handleEmailSignUp = useCallback(
    async (email: string, password: string): Promise<void> => {
      setLandingNotice(null);
      const result = await authClient.signUp.email({
        email,
        password,
        name: email.split("@")[0] || "you",
        callbackURL: "/",
      });
      const message = readAuthError(result);
      if (message) throw new Error(message);

      rememberUnlocked(null);
      await refetchSession();
      const token = (result.data as { token?: string | null } | null | undefined)?.token;
      if (!token) {
        setLandingNotice("Check your inbox and confirm your email, then sign in.");
      }
    },
    [refetchSession, rememberUnlocked],
  );

  const handleForgotPassword = useCallback(async (email: string): Promise<void> => {
    setLandingNotice(null);
    const result = await authClient.requestPasswordReset({
      email,
      redirectTo: "/reset-password",
    });
    const message = readAuthError(result);
    if (message) throw new Error(message);
    setLandingNotice("If that email has an account, a password reset link is on its way.");
  }, []);

  const handleJoinLegacy = useCallback(
    async (code: string): Promise<void> => {
      if (!code.trim().startsWith("pinboard://")) {
        setLandingNotice(
          "Recovery codes are entered after you sign in. Sign in first, and your pond will ask for it.",
        );
        throw new Error("Not a legacy sync code.");
      }

      const restored = await restoreBoardIdentity(code);
      const current = registryRef.current ?? emptyRegistry();
      const existing = current.ponds.find((pond) => pond.id === LEGACY_POND_ID);

      if (isAccountPond(existing)) {
        throw new Error("That code cannot replace an account pond.");
      }
      if (
        existing &&
        existing.link.mode === "synced" &&
        existing.link.boardId !== restored.boardId
      ) {
        throw new Error("This browser already has a different legacy sync code.");
      }

      let next: PondRegistry;
      if (existing) {
        next = {
          ...current,
          ponds: current.ponds.map((pond) =>
            pond.id === existing.id
              ? {
                  ...pond,
                  link: { mode: "synced", boardId: restored.boardId },
                }
              : pond,
          ),
        };
        if (existing.archivedAt) next = unarchivePond(next, existing.id);
        next = setActivePond(next, existing.id);
      } else {
        const pond: Pond = {
          id: LEGACY_POND_ID,
          name: "Imported pond",
          createdAt: Date.now(),
          link: { mode: "synced", boardId: restored.boardId },
        };
        next = {
          version: 1,
          activePondId: pond.id,
          ponds: [...current.ponds, pond],
        };
      }

      saveSyncCode(restored.syncCode);
      await persistRegistry(next);
      rememberIdentity(restored);
      setShowLanding(false);
      setLandingNotice(null);
      setAccountFlowError(null);
      setView("home");
      setSyncState("idle");
      setSyncError(null);
      setLastSync(null);
      resetPanels();
    },
    [persistRegistry, rememberIdentity, resetPanels],
  );

  // -------------------------------------------------------------------------
  // Local capture
  // -------------------------------------------------------------------------

  const handleDropLink = useCallback(
    async (input: DropLinkInput): Promise<void> => {
      if (!active || !store) throw new Error("No pond is open.");

      // Synced ponds use the server board id for stable cross-device ids.
      // Local ponds use their device-scoped pond id.
      const idScope = active.link.mode === "synced" ? active.link.boardId : active.id;
      const manualTags = normalizeTagList(input.tags);
      const autoTags = matchAutoTagRules(autoTagRules, input.url);
      const mergedInputTags = mergeTagLists(manualTags, autoTags);
      const draft = await makePin(
        {
          url: input.url,
          title: input.title ?? "",
          note: input.note,
          ...(mergedInputTags.length ? { tags: mergedInputTags } : {}),
          ...(input.unread ? { unread: true } : {}),
        },
        idScope,
      );

      const existing = await store.findByUrl(draft.urlCanonical);
      if (existing) {
        const title = input.title?.trim();
        const note = input.note?.trim();
        const nextTitle = title ? title.slice(0, 300) : existing.title;
        const nextNote = note ? note.slice(0, 1000) : existing.note;
        const nextTags = mergeTagLists(existing.tags, mergedInputTags);
        const nextUnread = input.unread ? true : existing.unread;
        const titleChanged = nextTitle !== existing.title;
        const noteChanged = (nextNote ?? "") !== (existing.note ?? "");
        const tagsChanged = !sameTagList(nextTags, normalizeTagList(existing.tags));
        const unreadChanged = nextUnread !== existing.unread;

        if (!titleChanged && !noteChanged && !tagsChanged && !unreadChanged) {
          showFlash("already saved.");
          return;
        }

        const candidate: LocalPin = { ...existing };
        if (titleChanged) candidate.title = nextTitle;
        if (noteChanged) {
          if (nextNote) candidate.note = nextNote;
          else delete candidate.note;
        }
        if (tagsChanged) candidate.tags = nextTags;
        if (unreadChanged) candidate.unread = nextUnread;

        const next =
          titleChanged || noteChanged || tagsChanged
            ? {
                ...finalizeEditedPin(existing, candidate),
                ...(unreadChanged ? { unread: nextUnread } : {}),
              }
            : { ...candidate, dirty: 1 as const, updatedAt: touch(existing) };
        await store.put(next);
        showFlash("updated the drop you already had.");
      } else {
        await store.put(enrichPin(draft));
        showFlash("saved.");
      }

      if (active.link.mode === "synced" && autoSync) void manualSync();
    },
    [active, autoSync, autoTagRules, manualSync, showFlash, store],
  );

  const handleUpdatePin = useCallback(
    async (id: string, changes: DropSheetUpdate): Promise<void> => {
      if (!store) return;
      try {
        const existing = await store.get(id);
        if (!existing || existing.deleted) return;
        const candidate: LocalPin = {
          ...existing,
          title: changes.title.trim().slice(0, 300),
          tags: normalizeTagList(changes.tags),
        };
        const note = changes.note.trim().slice(0, 1000);
        if (note) candidate.note = note;
        else delete candidate.note;

        await store.put(finalizeEditedPin(existing, candidate));
        showFlash("updated drop.");
        if (active?.link.mode === "synced" && autoSync) void manualSync();
      } catch {
        showFlash("could not update that drop.", "error");
      }
    },
    [active, autoSync, manualSync, showFlash, store],
  );

  const restoreDeletedPin = useCallback(
    async (pin: Pin): Promise<void> => {
      if (!store) return;
      try {
        await store.put({
          ...pin,
          deleted: false,
          dirty: 1,
          updatedAt: touch(pin),
        });
        showFlash("restored drop.");
        if (active?.link.mode === "synced" && autoSync) void manualSync();
      } catch {
        showFlash("could not restore that drop.", "error");
      }
    },
    [active, autoSync, manualSync, showFlash, store],
  );

  const handleDeletePin = useCallback(
    async (pin: Pin): Promise<void> => {
      if (!store) return;
      try {
        await store.remove(pin.id);
        setActivePinId((current) => (current === pin.id ? null : current));
        if (active?.link.mode === "synced" && autoSync) void manualSync();
        showFlash("removed drop.", "note", () => {
          void restoreDeletedPin(pin);
        });
      } catch {
        showFlash("could not remove that drop.", "error");
      }
    },
    [active, autoSync, manualSync, restoreDeletedPin, showFlash, store],
  );

  const patchPin = useCallback(
    async (pin: Pin, updater: (current: LocalPin) => LocalPin): Promise<void> => {
      if (!store) return;
      try {
        const current = (await store.get(pin.id)) ?? (pin as LocalPin);
        if (current.deleted) return;
        await store.put({
          ...updater(current),
          dirty: 1,
          updatedAt: touch(current),
        });
        if (active?.link.mode === "synced" && autoSync) void manualSync();
      } catch {
        showFlash("could not update that drop.", "error");
      }
    },
    [active, autoSync, manualSync, showFlash, store],
  );

  const handleToggleUnread = useCallback(
    (pin: Pin) => patchPin(pin, (current) => ({ ...current, unread: !current.unread })),
    [patchPin],
  );

  const handleToggleArchive = useCallback(
    (pin: Pin) => patchPin(pin, (current) => ({ ...current, archived: !current.archived })),
    [patchPin],
  );

  const handleSelectTag = useCallback(
    (tag: string) => {
      const normalized = tag.trim().toLowerCase().replace(/^#+/, "").replace(/[\s-]+/g, "-");
      if (!normalized) return;
      const token = `#${normalized}`;
      setActivePinId(null);
      setQuery(token);
      go("home");
      window.scrollTo({ top: 0 });
    },
    [go],
  );

  const handleImportBookmarks = useCallback(
    async (bookmarks: ImportedBookmark[]): Promise<{ added: number; skipped: number }> => {
      if (!active || !store) throw new Error("No pond is open.");
      const idScope = active.link.mode === "synced" ? active.link.boardId : active.id;
      const existing = await store.all();
      const existingUrls = new Set(
        existing.filter((pin) => !pin.deleted).map((pin) => pin.urlCanonical),
      );
      const queued = new Set<string>();
      const fresh: LocalPin[] = [];
      let skipped = 0;

      for (const item of bookmarks) {
        if (!isHttpUrl(item.url)) {
          skipped += 1;
          continue;
        }
        const canonical = canonicalizeUrl(item.url);
        if (existingUrls.has(canonical) || queued.has(canonical)) {
          skipped += 1;
          continue;
        }
        queued.add(canonical);
        const ruleTags = matchAutoTagRules(autoTagRules, item.url);
        const tags = mergeTagLists(item.tags, ruleTags);
        const draft = await makePin(
          {
            url: item.url,
            title: item.title,
            description: item.description,
            note: item.note,
            selection: item.selection,
            image: item.image,
            favicon: item.favicon,
            tags,
            unread: item.unread,
            archived: item.archived,
            createdAt: item.createdAt,
          },
          idScope,
        );
        fresh.push(enrichPin(draft));
      }

      if (fresh.length) {
        await store.bulkPut(fresh);
        if (active.link.mode === "synced" && autoSync) void manualSync();
      }
      return { added: fresh.length, skipped };
    },
    [active, autoSync, autoTagRules, manualSync, store],
  );

  const handleRenameTag = useCallback(
    async (fromTag: string, toTag: string): Promise<number> => {
      if (!store) return 0;
      const updated = await renameTagInStore(store, fromTag, toTag);
      if (updated && active?.link.mode === "synced" && autoSync) void manualSync();
      return updated;
    },
    [active, autoSync, manualSync, store],
  );

  const handleDeleteTag = useCallback(
    async (tag: string): Promise<number> => {
      if (!store) return 0;
      const updated = await deleteTagFromStore(store, tag);
      if (updated && active?.link.mode === "synced" && autoSync) void manualSync();
      return updated;
    },
    [active, autoSync, manualSync, store],
  );

  const handleSaveAutoTagRules = useCallback((rules: string) => {
    setAutoTagRules(rules);
  }, []);

  const handleBulkAction = useCallback(
    async (ids: string[], action: BulkAction): Promise<void> => {
      if (!store || !ids.length) return;
      try {
        if (action.kind === "delete") {
          for (const id of ids) await store.remove(id);
          setActivePinId((current) => (current && ids.includes(current) ? null : current));
          showFlash(`removed ${countText(ids.length)}.`);
        } else if (action.kind === "addTags") {
          const tags = normalizeTagList(action.tags);
          if (!tags.length) return;
          const count = await bulkUpdatePins(store, ids, (pin) => ({
            ...pin,
            tags: mergeTagLists(pin.tags, tags),
          }));
          showFlash(count ? `added tags to ${countText(count)}.` : "nothing changed.");
        } else {
          let apply: ((pin: LocalPin) => LocalPin) | null = null;
          if (action.kind === "markRead") apply = (pin) => ({ ...pin, unread: false });
          else if (action.kind === "markUnread") apply = (pin) => ({ ...pin, unread: true });
          else if (action.kind === "archive") apply = (pin) => ({ ...pin, archived: true });
          else if (action.kind === "unarchive") apply = (pin) => ({ ...pin, archived: false });
          if (!apply) return;
          const count = await bulkUpdatePins(store, ids, apply);
          const verb =
            action.kind === "markRead"
              ? "marked read"
              : action.kind === "markUnread"
                ? "marked unread"
                : action.kind === "archive"
                  ? "archived"
                  : "unarchived";
          showFlash(count ? `${verb} ${countText(count)}.` : "nothing changed.");
        }
        if (active?.link.mode === "synced" && autoSync) void manualSync();
      } catch {
        showFlash("could not update those drops.", "error");
      }
    },
    [active, autoSync, manualSync, showFlash, store],
  );

  const handleSaveBundle = useCallback(
    (bundle: SavedBundle) => {
      saveBundle(bundle);
      showFlash(`saved bundle "${bundle.name}".`);
    },
    [showFlash],
  );

  const handleDeleteBundle = useCallback(
    (id: string) => {
      const target = bundles.find((bundle) => bundle.id === id);
      removeBundle(id);
      showFlash(target ? `removed bundle "${target.name}".` : "removed bundle.");
    },
    [bundles, showFlash],
  );

  const handleSaveSearchBundle = useCallback(() => {
    const trimmed = query.trim();
    if (!trimmed) return;
    const name = trimmed.length > 60 ? `${trimmed.slice(0, 57)}…` : trimmed;
    const bundle = bundleFromSearch(name, trimmed, bundles);
    saveBundle(bundle);
    showFlash(`saved bundle "${bundle.name}".`);
  }, [bundles, query, showFlash]);

  // -------------------------------------------------------------------------
  // Sign out
  // -------------------------------------------------------------------------

  /** Clears in-memory account state. Registry, pins, and sealed keys stay. */
  const clearSessionState = useCallback(async (): Promise<void> => {
    accountFlowSessionRef.current = null;
    setFlowSessionId(null);
    unlockDismissedRef.current = null;
    syncStoppedRef.current = null;
    setMergeState(null);
    setUnlockRequest(null);
    setRecoveryNotice(null);
    setKeyWarning(null);
    rememberUnlocked(null);
    setSyncState("off");
    setSyncError(null);
    setLastSync(null);
    setAccountFlowError(null);
    setView("home");
    setShowLanding(false);
    setLandingNotice(null);
    window.history.replaceState(null, "", window.location.pathname);
    await refetchSession();
  }, [rememberUnlocked, refetchSession]);

  const signOut = useCallback(async (): Promise<void> => {
    try {
      const result = await authClient.signOut();
      const message = readAuthError(result);
      if (message) throw new Error(message);
      await clearSessionState();
    } catch (cause) {
      setSyncError(safeMessage(cause, "Could not sign out. Check your connection and try again."));
      setView("home");
    }
  }, [clearSessionState]);

  /**
   * Explicitly moves the active legacy sync-code pond into the signed-in
   * account. Same pond id and pins; the sync secret becomes the account DEK,
   * a recovery code is shown once, and the sync code is forgotten here.
   */
  const claimActiveLegacyPond = useCallback(async (): Promise<void> => {
    if (!session?.user.id) {
      setShowLanding(true);
      return;
    }
    const pond = active;
    const currentIdentity = identityRef.current;
    if (!isLegacyPond(pond) || !currentIdentity || currentIdentity.boardId !== pond.link.boardId) {
      showFlash("Open this pond with its sync code first.", "error");
      return;
    }

    const confirmed = window.confirm(
      "Move this pond into your account? Browsers that still use the sync code will stop syncing until they sign in. Your drops stay as they are.",
    );
    if (!confirmed) return;

    try {
      const claimed = await claimLegacyPond(
        pond.id,
        pond.link.boardId,
        currentIdentity.syncSecret,
        currentIdentity.authToken,
      );
      const current = registryRef.current;
      if (!current) throw new Error("The pond registry is unavailable.");
      const next = linkPondInRegistry(current, pond.id, {
        mode: "synced",
        boardId: claimed.boardId,
        ownerUserId: session.user.id,
      });
      await persistRegistry(next);
      // The code is the old credential and also key material. The recovery
      // code now protects the same key, so keep no plaintext copy here.
      clearSyncCode();
      rememberIdentity(null);
      syncStoppedRef.current = null;
      setSyncError(null);

      if (claimed.recoveryCode) {
        setRecoveryNotice({
          code: claimed.recoveryCode,
          dek: claimed.dek,
          pondId: pond.id,
          sealed: claimed.sealed,
        });
      } else {
        rememberUnlocked({ pondId: pond.id, dek: claimed.dek });
        showFlash("This pond is now in your account.");
      }
    } catch (cause) {
      showFlash(safeMessage(cause, "Couldn't move this pond into your account."), "error");
    }
  }, [active, persistRegistry, rememberIdentity, rememberUnlocked, session, showFlash]);

  /**
   * Deletes the active pond's drops and sealed key from this browser and
   * removes it from the registry. Server copies are never touched.
   */
  const deleteActiveLocalCopy = useCallback(async (): Promise<void> => {
    const pond = active;
    if (!pond) return;
    const pondStore = createPondStore(db, pond.id);
    const pondPins = await pondStore.all();
    const count = pondPins.filter((pin) => !pin.deleted).length;
    const unsynced = pondPins.filter((pin) => pin.dirty === 1).length;
    const name = pond.name.trim() || "this pond";

    const message = isAccountPond(pond)
      ? `Delete ${name} from this browser? The account copy stays on the server and can be unlocked again with the recovery code.${
          unsynced ? ` ${countText(unsynced)} have not synced yet and will be lost.` : ""
        }`
      : isLegacyPond(pond)
        ? `Delete ${name} from this browser? Its sync code is also removed from here, so copy it first if you still need it. Drops already synced stay on the server.`
        : `Delete ${name}? It only exists on this device, so its ${countText(count)} will be gone for good.`;
    if (!window.confirm(message)) return;

    try {
      await deletePondData(db, pond.id);
      await deleteLocalPondKeys(pond.id);
      if (isLegacyPond(pond)) {
        clearSyncCode();
        rememberIdentity(null);
      }
      if (unlockedRef.current?.pondId === pond.id) rememberUnlocked(null);
      const current = registryRef.current;
      if (current) await persistRegistry(removePond(current, pond.id));
      syncStoppedRef.current = null;
      setSyncState("off");
      setSyncError(null);
      setLastSync(null);
      resetPanels();
      go("home");
      showFlash(`${name} was deleted from this browser.`);
    } catch (cause) {
      showFlash(safeMessage(cause, "Could not delete the local copy."), "error");
    }
  }, [active, db, go, persistRegistry, rememberIdentity, rememberUnlocked, resetPanels, showFlash]);

  /** Downloads the server-side account export: metadata plus ciphertext only. */
  const exportAccountData = useCallback(async (): Promise<void> => {
    try {
      const data = await exportAccount();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const anchor = document.createElement("a");
      anchor.href = URL.createObjectURL(blob);
      anchor.download = `pond-account-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(anchor.href), 1000);
    } catch (cause) {
      showFlash(safeMessage(cause, "Could not export the account."), "error");
    }
  }, [showFlash]);

  /**
   * Deletes the account and its server data. Drops cached in this browser
   * are kept as local ponds, detached from the deleted board.
   */
  const deleteAccountAndData = useCallback(async (): Promise<void> => {
    const userId = session?.user.id;
    if (!userId) return;
    await deleteAccount();

    const current = registryRef.current;
    if (current) {
      let next = current;
      for (const pond of current.ponds) {
        if (pond.link.mode !== "synced" || pond.link.ownerUserId !== userId) continue;
        await detachPondData(db, pond.id);
        await deleteLocalPondKeys(pond.id);
        next = linkPondInRegistry(next, pond.id, { mode: "local" });
      }
      if (next !== current) await persistRegistry(next);
    }

    // The server already removed every session; this only clears the cookie.
    await authClient.signOut().catch(() => undefined);
    await clearSessionState();
    showFlash("Your account is deleted. Drops on this browser are still here.");
  }, [clearSessionState, db, persistRegistry, session?.user.id, showFlash]);

  const requestSyncLocalPond = useCallback(() => {
    if (session?.user.id) {
      explicitSyncRef.current = true;
      void startAccountFlow(session.user.id);
      return;
    }
    setShowLanding(true);
  }, [session, startAccountFlow]);

  /** The one sync control: sign in, link, unlock, or sync, as needed. */
  const handleSyncButton = useCallback(() => {
    if (!active) return;
    if (active.link.mode === "local") {
      requestSyncLocalPond();
      return;
    }
    if (isAccountPond(active)) {
      if (!session) {
        setShowLanding(true);
        return;
      }
      if (unlockedRef.current?.pondId !== active.id) {
        manualUnlock();
        return;
      }
    }
    void manualSync();
  }, [active, manualSync, manualUnlock, requestSyncLocalPond, session]);

  // Device-only drops from the pond extension in this browser arrive here,
  // so the extension and the web app share one pond without an account.
  useEffect(() => {
    if (!active || !store || isLegacyPond(active)) return;
    const idScope = active.link.mode === "synced" ? active.link.boardId : active.id;
    return connectExtensionBridge(store, idScope, (count) => {
      showFlash(`${countText(count)} from the extension.`);
      if (active.link.mode === "synced" && autoSync) void manualSync();
    });
  }, [active, autoSync, manualSync, showFlash, store]);

  // One pond per browser: fold any other local ponds into the open one. The
  // merge is local (no key needed) and dedupes by URL; sources are archived,
  // not deleted, so nothing is lost if it is interrupted.
  const consolidatedRef = useRef(false);
  useEffect(() => {
    if (booting || consolidatedRef.current) return;
    const current = registryRef.current;
    const target = activePond(current);
    if (!current || !target || isLegacyPond(target)) return;
    const sources = current.ponds.filter(
      (pond) => pond.id !== target.id && !pond.archivedAt && pond.link.mode === "local",
    );
    consolidatedRef.current = true;
    if (!sources.length) return;
    void (async () => {
      try {
        const targetStore = createPondStore(db, target.id);
        const scope = target.link.mode === "synced" ? target.link.boardId : target.id;
        let next = current;
        let merged = 0;
        for (const source of sources) {
          const result = await mergeLocalIntoPond({
            source: createPondStore(db, source.id),
            target: targetStore,
            targetBoardId: scope,
          });
          merged += result.merged;
          next = archivePond(next, source.id);
        }
        await persistRegistry(next);
        if (merged) showFlash(`Moved ${countText(merged)} from other ponds on this browser into this one.`);
      } catch (cause) {
        consolidatedRef.current = false;
        showFlash(safeMessage(cause, "Couldn't combine the drops on this browser."), "error");
      }
    })();
  }, [booting, db, persistRegistry, registry, showFlash]);

  // -------------------------------------------------------------------------
  // Derived view state
  // -------------------------------------------------------------------------

  const visible = useMemo(
    () => pins.filter((pin) => !pin.deleted && !pin.url.startsWith("devtools://")),
    [pins],
  );
  const index = useMemo(() => createSearchIndex(visible), [visible]);
  // Search runs on a deferred copy of the query, so typing stays instant even
  // when a large pond takes a frame or two to rank.
  const deferredQuery = useDeferredValue(query);
  const smartChoice = useSmartSearchChoice();
  const smartStatus = useSmartSearchStatus();
  const smartReady = smartStatus.state === "ready";
  useEffect(() => resumeSmartSearch(), []);
  const semanticRemaining = useSemanticUpgrade(store, pins, smartReady);
  const queryVector = useQueryVector(deferredQuery, smartReady);
  const filtered = useMemo(
    () =>
      deferredQuery.trim()
        ? searchPins(visible, deferredQuery, index, 40, {
            queryVectors: queryVector ? { [SEMANTIC_MODEL]: queryVector } : {},
          })
        : [],
    [visible, deferredQuery, index, queryVector],
  );
  const searching = query.trim().length > 0;
  const activePin = useMemo(
    () => (activePinId ? visible.find((pin) => pin.id === activePinId) ?? null : null),
    [activePinId, visible],
  );

  const openPin = useCallback((pin: Pin) => {
    setActivePinId(pin.id);
  }, []);

  const openPinFromProfile = useCallback(
    (pin: Pin) => {
      setActivePinId(pin.id);
      go("home");
    },
    [go],
  );

  const exportBoard = useCallback(() => {
    const blob = new Blob(
      [JSON.stringify({ version: 1, exportedAt: Date.now(), pins: visible }, null, 2)],
      { type: "application/json" },
    );
    const anchor = document.createElement("a");
    anchor.href = URL.createObjectURL(blob);
    anchor.download = `pond-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(anchor.href), 1000);
  }, [visible]);

  useEffect(() => {
    const apply = () => {
      const hash = window.location.hash.replace("#", "");
      setView(hash === "profile" ? "profile" : "home");
    };
    apply();
    window.addEventListener("hashchange", apply);
    return () => window.removeEventListener("hashchange", apply);
  }, []);

  const isAccountActive = isAccountPond(active);
  const isLegacyActive = isLegacyPond(active);
  const accountLocked =
    isAccountActive &&
    (!session ||
      session.user.id !== active.link.ownerUserId ||
      unlocked?.pondId !== active.id);
  const syncKind = !active
    ? "local"
    : active.link.mode === "local"
      ? "local"
      : active.link.ownerUserId
        ? "account"
        : "legacy";
  const accountUser = session?.user
    ? { email: session.user.email, name: session.user.name }
    : null;
  const hasAnyPond = Boolean(registry && registry.ponds.length > 0);
  const awaitingSessionFlow = Boolean(
    session && !accountFlowError && flowSessionId !== session.user.id,
  );
  const syncBusy =
    Boolean(mergeState?.busy) || accountFlowBusy || (active?.link.mode === "synced" && syncState === "syncing");
  const syncButton: { label: string; state: "idle" | "syncing" | "error" | "off" } = !active
    ? { label: "Sync", state: "off" }
    : syncBusy
      ? { label: "Syncing…", state: "syncing" }
      : active.link.mode === "local"
        ? { label: session ? "Sync this pond" : "Sign in to sync", state: "off" }
        : accountLocked
          ? { label: session ? "Unlock to sync" : "Sign in to sync", state: "off" }
          : syncState === "error"
            ? { label: "Sync failed. Try again", state: "error" }
            : lastSync
              ? { label: `Synced ${relativeTime(lastSync)}. Sync now`, state: "idle" }
              : { label: "Sync now", state: "idle" };

  const effectiveSyncState: SyncState =
    !active || active.link.mode === "local" ? "off" : syncState;
  const effectiveSyncError =
    !active || active.link.mode === "local" ? null : syncError;

  const landingNode = (
    <>
      <LandingView
        key={showLanding || (isAccountActive && !session) || (isLegacyActive && !identity) ? "auth-open" : "landing"}
        onCreate={handleCreateLocal}
        onJoin={handleJoinLegacy}
        onProviderAuth={handleProviderAuth}
        onEmailAuth={handleEmailAuth}
        onEmailSignUp={handleEmailSignUp}
        onForgotPassword={handleForgotPassword}
        availableProviders={availableProviders}
        initialAuthOpen={showLanding || (isAccountActive && !session) || (isLegacyActive && !identity)}
      />
      {landingNotice ? (
        <div className={styles.landingNotice} role="status">
          {landingNotice}
        </div>
      ) : null}
      {isAccountActive && !session ? (
        <div className={styles.lockedNote} role="status">
          <span>your pond is locked.</span>
          <span>sign in to unlock it.</span>
        </div>
      ) : null}
      {isLegacyActive && !identity ? (
        <div className={styles.lockedNote} role="status">
          <span>this pond needs its sync code.</span>
          <span>enter it below to open it.</span>
        </div>
      ) : null}
      {showLanding ? (
        <button
          type="button"
          className={styles.backToPond}
          onClick={() => setShowLanding(false)}
        >
          back
        </button>
      ) : null}
    </>
  );

  const bootNode = (
    <main className="boot wall-grid-bg">
      <Wordmark />
      <p className="wall-mono">opening your pond…</p>
    </main>
  );

  const overlays = (
    <>
      <DropLinkForm
        open={dropOpen}
        onClose={() => setDropOpen(false)}
        onSubmit={handleDropLink}
        initialUrl={dropInitial.url}
        initialTitle={dropInitial.title}
        initialNote={dropInitial.note}
        autoTagRules={autoTagRules}
      />

      <ExtensionDialog open={extensionOpen} onClose={() => setExtensionOpen(false)} />

      <RecoveryUnlockDialog
        open={Boolean(unlockRequest)}
        pondName={unlockRequest?.pond.name}
        busy={unlockBusy}
        error={unlockError}
        onSubmit={handleRecoveryUnlock}
        onPasskey={
          unlockRequest && passkeyUnlockFor === unlockRequest.boardId
            ? handlePasskeyUnlock
            : undefined
        }
        onCancel={cancelRecoveryUnlock}
      />

      <RecoveryCodeDialog
        open={Boolean(recoveryNotice)}
        code={recoveryNotice?.code ?? ""}
        onDone={handleRecoveryDone}
      />
    </>
  );

  const toasts = (
    <div className="pond-toasts">
      {effectiveSyncError ? (
        <div className="pond-toast pond-toast--error" role="alert">
          <span>{effectiveSyncError}</span>
          <button
            type="button"
            className="wall-button wall-button--quiet"
            onClick={() => void manualSync()}
          >
            retry
          </button>
        </div>
      ) : null}

      {accountFlowError ? (
        <div className="pond-toast pond-toast--error" role="alert">
          <span>{accountFlowError}</span>
          {session ? (
            <button
              type="button"
              className="wall-button wall-button--quiet"
              onClick={() => void startAccountFlow(session.user.id)}
            >
              retry
            </button>
          ) : null}
        </div>
      ) : null}

      {flash ? (
        <div
          className={`${styles.flashToast} ${
            flash.kind === "error" ? styles.flashToastError : ""
          }`}
          role={flash.kind === "error" ? "alert" : "status"}
        >
          <span>{flash.text}</span>
          {flash.undo ? (
            <button
              type="button"
              className="wall-button wall-button--quiet"
              onClick={() => {
                const undo = flash.undo;
                setFlash(null);
                undo?.();
              }}
            >
              undo
            </button>
          ) : null}
        </div>
      ) : null}

      {isAccountActive && accountLocked && !unlockRequest ? (
        <div className={styles.lockToast} role="status">
          <span>your pond is locked. new drops stay here until you unlock it.</span>
          <button type="button" className="wall-button wall-button--quiet" onClick={manualUnlock}>
            unlock
          </button>
        </div>
      ) : null}

      {keyWarning ? (
        <div className={styles.lockToast} role="status">
          <span>{keyWarning}</span>
          <button
            type="button"
            className="wall-button wall-button--quiet"
            onClick={() => setKeyWarning(null)}
          >
            dismiss
          </button>
        </div>
      ) : null}
    </div>
  );

  // -------------------------------------------------------------------------
  // Render gates
  // -------------------------------------------------------------------------

  if (booting) return bootNode;

  if (!active) {
    if (sessionPending) return bootNode;
    if (awaitingSessionFlow || accountFlowBusy) return bootNode;
    if (!session && (!hasAnyPond || showLanding)) return landingNode;
    return (
      <main className={`${styles.onboarding} wall-grid-bg`}>
        <div className={styles.onboardingPanel}>
          <Wordmark />
          <h1 className={styles.onboardingTitle}>no pond yet.</h1>
          <p className={styles.onboardingCopy}>
            {accountFlowError ??
              "There's no pond on this browser yet. Start one here, or sign in to open yours."}
          </p>

          <div className={styles.onboardingActions}>
            <button
              type="button"
              className="wall-button wall-button--primary"
              onClick={() => void handleCreateLocal()}
            >
              <Plus size={14} strokeWidth={1.75} aria-hidden="true" />
              start a pond
            </button>
            {accountFlowError && session ? (
              <button
                type="button"
                className="wall-button"
                onClick={() => void startAccountFlow(session.user.id)}
              >
                try again
              </button>
            ) : null}
            {!session ? (
              <button
                type="button"
                className="wall-button"
                onClick={() => setShowLanding(true)}
              >
                sign in
              </button>
            ) : (
              <button type="button" className="wall-button" onClick={() => void signOut()}>
                sign out
              </button>
            )}
          </div>

        </div>
        {toasts}
        {overlays}
      </main>
    );
  }

  if (isAccountActive && sessionPending) return bootNode;
  if (isAccountActive && !session) return landingNode;
  if (showLanding && !session) return landingNode;

  if (isLegacyActive && !identity) return landingNode;

  if (view === "profile") {
    return (
      <>
        <ProfileView
          pond={active}
          syncKind={syncKind}
          account={accountUser}
          identity={identity}
          locked={accountLocked}
          pins={visible}
          lastSync={lastSync}
          syncState={effectiveSyncState}
          syncError={effectiveSyncError}
          onBack={() => go("home")}
          onSync={manualSync}
          onUnlock={manualUnlock}
          onSyncThisPond={requestSyncLocalPond}
          onClaimLegacy={claimActiveLegacyPond}
          onAddPasskey={syncKind === "account" && !accountLocked ? addPasskeyToActivePond : null}
          onDeleteLocalCopy={deleteActiveLocalCopy}
          onExportAccount={session ? exportAccountData : null}
          onDeleteAccount={session ? deleteAccountAndData : null}
          onExport={exportBoard}
          semanticRemaining={semanticRemaining}
          unlockedDek={unlocked?.pondId === active.id ? unlocked.dek : null}
          extensionInstalled={extension.installed}
          onSignOut={session ? signOut : null}
          onOpenPin={openPinFromProfile}
          onSelectTag={handleSelectTag}
          onImportBookmarks={handleImportBookmarks}
          onRenameTag={handleRenameTag}
          onDeleteTag={handleDeleteTag}
          autoTagRules={autoTagRules}
          onSaveAutoTagRules={handleSaveAutoTagRules}
        />
        {toasts}
        {overlays}
      </>
    );
  }

  return (
    <main className="pond-home">
      <HeroField />

      <div className="pond-utility">
        {extension.installed !== true || extension.updateAvailable ? (
          <button
            type="button"
            className={`pond-utility__ext${extension.updateAvailable ? " pond-utility__ext--update" : ""}`}
            onClick={() => setExtensionOpen(true)}
            aria-label={
              extension.updateAvailable ? "Update browser extension" : "Get browser extension"
            }
            title={extension.updateAvailable ? "Update browser extension" : "Get browser extension"}
          >
            <Puzzle size={13} strokeWidth={1.7} aria-hidden="true" />
            {extension.updateAvailable
              ? `update ext${extension.latestVersion ? ` v${extension.latestVersion}` : ""}`
              : "extension"}
          </button>
        ) : null}

        <button
          type="button"
          onClick={handleSyncButton}
          aria-label={syncButton.label}
          title={syncButton.label}
          data-sync={syncButton.state}
          aria-busy={syncButton.state === "syncing"}
        >
          <AnimatedIcon name="sync" size={20} />
        </button>

        <button
          type="button"
          onClick={() => openDropForm()}
          aria-label="Save a link"
          title="Drop a link"
        >
          <AnimatedIcon name="link" size={20} />
        </button>

        <button type="button" onClick={() => go("profile")} aria-label="Profile" title="Profile">
          <AnimatedIcon name="profile" size={20} />
        </button>

        <Link
          href="/docs"
          className="pond-utility__link"
          aria-label="Documentation"
          title="Documentation"
        >
          docs
        </Link>
      </div>

      <PondSearch query={query} searching={searching} onQueryChange={setQuery} />

      {smartChoice === "unset" && visible.length > 0 && !searching ? (
        <aside className="pond-offer" aria-labelledby="pond-offer-title">
          <h2 id="pond-offer-title" className="pond-offer__title">
            smarter search
          </h2>
          <p className="pond-offer__copy">
            Download a small language model (about 20 MB, once) so your pond finds drops by
            meaning and suggests better tags. It runs only in this browser. Nothing you save
            leaves it.
          </p>
          <div className="pond-offer__actions">
            <button
              type="button"
              className="wall-button wall-button--primary"
              onClick={() => setSmartSearch("on")}
            >
              turn it on
            </button>
            <button type="button" className="wall-button" onClick={() => setSmartSearch("off")}>
              no thanks
            </button>
          </div>
        </aside>
      ) : null}

      {toasts}

      {searching ? (
        <section className="pond-results" id="pond-results" aria-label="Search results">
          <div className={styles.resultsBar}>
            <p
              className={`${styles.resultsCount} pond-results__count wall-mono`}
              aria-live="polite"
            >
              {countText(filtered.length)}
            </p>
            <button
              type="button"
              className="wall-button wall-button--quiet"
              onClick={handleSaveSearchBundle}
            >
              save as bundle
            </button>
          </div>
          <p className={styles.searchSyntax}>
            supports #tag, -tag, site:, &quot;phrase&quot;, is:unread, is:archived
          </p>

          {filtered.length ? (
            <div className="pond-results__grid">
              {filtered.map((pin) => (
                <DropCard key={pin.id} pin={pin} onOpen={openPin} variant="grid" />
              ))}
            </div>
          ) : (
            <p className="pond-results__empty">nothing matches that.</p>
          )}
        </section>
      ) : (
        <PondBrowse
          pins={visible}
          bundles={bundles}
          query={query}
          onOpenPin={openPin}
          onBulkAction={handleBulkAction}
          onSaveBundle={handleSaveBundle}
          onDeleteBundle={handleDeleteBundle}
          onAddLink={() => openDropForm()}
          onOpenImport={() => go("profile")}
          onOpenExtension={
            extension.installed !== true || extension.updateAvailable
              ? () => setExtensionOpen(true)
              : undefined
          }
        />
      )}

      <DropSheet
        pin={activePin}
        pins={visible}
        onClose={() => setActivePinId(null)}
        onSelect={openPin}
        onSelectTag={handleSelectTag}
        onToggleUnread={handleToggleUnread}
        onToggleArchive={handleToggleArchive}
        onUpdate={handleUpdatePin}
        onDelete={handleDeletePin}
      />

      {overlays}
    </main>
  );
};
