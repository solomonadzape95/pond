"use client";

import { useLiveQuery } from "dexie-react-hooks";
import { Check, Copy, UserRound } from "lucide-react";
import { Clickon } from "./icon";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  createBoardIdentity,
  createPinStore,
  createSearchIndex,
  enrichPins,
  restoreBoardIdentity,
  searchPins,
  SyncClient,
  syncStore,
  type BoardIdentity,
  type LocalPin,
  type Pin,
} from "@pinboard/core";
import { DropCard } from "./drop-card";
import { DropSheet } from "./drop-sheet";
import { LandingView } from "./landing-view";
import { PondMarquee } from "./pond-marquee";
import { PondSearch } from "./pond-search";
import { ProfileView } from "./profile-view";
import { Wordmark } from "./wordmark";
import { useDocumentTitle } from "@/lib/client/app-name";
import { clearSyncCode, loadSyncCode, saveSyncCode } from "@/lib/client/storage";

type SyncState = "idle" | "syncing" | "error";
type View = "home" | "profile";

const countText = (count: number): string => `${count} ${count === 1 ? "drop" : "drops"}`;

export const PinboardApp = () => {
  useDocumentTitle();
  const store = useMemo(() => createPinStore("pinboard-web"), []);
  const pins = useLiveQuery(() => store.all(), [store], [] as LocalPin[]);
  const [identity, setIdentity] = useState<BoardIdentity | null>(null);
  const [booting, setBooting] = useState(true);
  const [view, setView] = useState<View>("home");
  const [receipt, setReceipt] = useState(false);
  const [syncState, setSyncState] = useState<SyncState>("idle");
  const [syncError, setSyncError] = useState<string | null>(null);
  const [lastSync, setLastSync] = useState<number | null>(null);
  const [query, setQuery] = useState("");
  const [activePinId, setActivePinId] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const syncRef = useRef(false);

  const go = useCallback((next: View) => {
    setView(next);
    const nextHash = next === "home" ? "" : `#${next}`;
    window.history.replaceState(null, "", `${window.location.pathname}${nextHash}`);
    window.scrollTo({ top: 0 });
  }, []);

  const syncNow = useCallback(
    async (target: BoardIdentity | null = identity) => {
      if (!target || syncRef.current) return;
      syncRef.current = true;
      setSyncState("syncing");
      setSyncError(null);
      try {
        await syncStore(store, target, window.location.origin);
        await enrichPins(store);
        await syncStore(store, target, window.location.origin);
        setLastSync(Date.now());
        setSyncState("idle");
      } catch (cause) {
        setSyncState("error");
        setSyncError(cause instanceof Error ? cause.message : "Sync failed. Your local drops are safe.");
      } finally {
        syncRef.current = false;
      }
    },
    [identity, store],
  );

  useEffect(() => {
    const apply = () => {
      const hash = window.location.hash.replace("#", "");
      setView(hash === "profile" ? "profile" : "home");
    };
    apply();
    window.addEventListener("hashchange", apply);
    return () => window.removeEventListener("hashchange", apply);
  }, []);

  useEffect(() => {
    const code = loadSyncCode();
    if (!code) {
      window.setTimeout(() => setBooting(false), 0);
      return;
    }
    restoreBoardIdentity(code)
      .then((restored) => {
        setIdentity(restored);
        setBooting(false);
      })
      .catch(() => {
        clearSyncCode();
        setBooting(false);
      });
  }, []);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === "pinboard.syncCode") window.location.reload();
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  useEffect(() => {
    if (!identity) return;
    const kickoff = window.setTimeout(() => void syncNow(identity), 0);
    const timer = window.setInterval(() => void syncNow(identity), 30_000);
    const onVisible = () => {
      if (document.visibilityState === "visible") void syncNow(identity);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearTimeout(kickoff);
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [identity, syncNow]);

  const visible = useMemo(
    () => pins.filter((pin) => !pin.deleted && !pin.url.startsWith("devtools://")),
    [pins],
  );
  const index = useMemo(() => createSearchIndex(visible), [visible]);
  const filtered = useMemo(() => searchPins(visible, query, index), [visible, query, index]);
  const searching = query.trim().length > 0;
  const activePin = useMemo(
    () => (activePinId ? visible.find((pin) => pin.id === activePinId) ?? null : null),
    [activePinId, visible],
  );

  const handleCreate = async () => {
    const created = await createBoardIdentity();
    saveSyncCode(created.syncCode);
    setIdentity(created);
    setReceipt(true);
  };

  const handleJoin = async (code: string) => {
    const restored = await restoreBoardIdentity(code);
    await new SyncClient(restored, window.location.origin).register();
    saveSyncCode(restored.syncCode);
    setIdentity(restored);
    setReceipt(false);
  };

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

  const copyCode = async () => {
    if (!identity) return;
    await navigator.clipboard.writeText(identity.syncCode);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1400);
  };

  const exportBoard = () => {
    const blob = new Blob([JSON.stringify({ version: 1, exportedAt: Date.now(), pins: visible }, null, 2)], {
      type: "application/json",
    });
    const anchor = document.createElement("a");
    anchor.href = URL.createObjectURL(blob);
    anchor.download = `pond-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(anchor.href), 1000);
  };

  const signOut = async () => {
    await store.db.pins.clear();
    await store.db.meta.clear();
    clearSyncCode();
    window.history.replaceState(null, "", window.location.pathname);
    window.location.reload();
  };

  if (booting) {
    return (
      <main className="boot wall-grid-bg">
        <Wordmark />
        <p className="wall-mono">opening the pond…</p>
      </main>
    );
  }

  if (!identity) {
    return <LandingView onCreate={handleCreate} onJoin={handleJoin} />;
  }

  if (view === "profile") {
    return (
      <ProfileView
        identity={identity}
        pins={visible}
        lastSync={lastSync}
        syncState={syncState}
        syncError={syncError}
        onBack={() => go("home")}
        onSync={() => syncNow()}
        onExport={exportBoard}
        onSignOut={signOut}
        onOpenPin={openPinFromProfile}
      />
    );
  }

  return (
    <main className="pond-home">
      <div className="pond-utility">
        <button type="button" onClick={() => go("profile")} aria-label="Profile" title="Profile">
          <UserRound size={16} strokeWidth={1.5} aria-hidden="true" />
        </button>
      </div>

      <PondSearch query={query} searching={searching} onQueryChange={setQuery} />

      <div className="pond-toasts">
        {syncError ? (
          <div className="pond-toast pond-toast--error" role="alert">
            <span>{syncError}</span>
            <button type="button" className="wall-button wall-button--quiet" onClick={() => void syncNow()}>
              retry
            </button>
          </div>
        ) : null}

        {receipt ? (
          <aside className="receipt receipt--float">
            <div>
              <p className="receipt-title">your pond is ready.</p>
              <p className="receipt-copy">
                Paste this into the extension or another browser. It is the only key to your pond.
              </p>
            </div>
            <div className="receipt-code">
              <code>{identity.syncCode}</code>
              <button type="button" className="wall-button wall-button--quiet" onClick={copyCode}>
                {copied ? <Check size={14} strokeWidth={1.5} /> : <Copy size={14} strokeWidth={1.5} />}
                {copied ? "copied" : "copy"}
              </button>
            </div>
            <button
              type="button"
              className="icon-button receipt-close"
              onClick={() => setReceipt(false)}
              aria-label="Dismiss"
            >
              <Clickon name="cancel" size={13} />
            </button>
          </aside>
        ) : null}
      </div>

      {searching ? (
        <section className="pond-results" id="pond-results" aria-label="Search results">
          <p className="pond-results__count wall-mono" aria-live="polite">
            {countText(filtered.length)}
          </p>

          {filtered.length ? (
            <div className="pond-results__grid">
              {filtered.map((pin) => (
                <DropCard key={pin.id} pin={pin} onOpen={openPin} variant="grid" />
              ))}
            </div>
          ) : (
            <p className="pond-results__empty">nothing in the pond for that.</p>
          )}
        </section>
      ) : (
        <PondMarquee pins={visible} onOpen={openPin} />
      )}

      <DropSheet pin={activePin} pins={visible} onClose={() => setActivePinId(null)} onSelect={openPin} />
    </main>
  );
};
