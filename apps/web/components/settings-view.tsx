"use client";

import { Check, Loader2, LogOut, RefreshCw } from "lucide-react";
import Link from "next/link";
import { AppNameField } from "./app-name-field";
import { Clickon } from "./icon";
import { useState } from "react";
import type { BoardIdentity } from "@pinboard/core";

type SyncState = "idle" | "syncing" | "error";

type Props = {
  identity: BoardIdentity;
  pinCount: number;
  lastSync: number | null;
  syncState: SyncState;
  onSync: () => Promise<void>;
  onExport: () => void;
  onSignOut: () => Promise<void>;
};

export const SettingsView = ({ identity, pinCount, lastSync, syncState, onSync, onExport, onSignOut }: Props) => {
  const [copied, setCopied] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const copy = async () => {
    await navigator.clipboard.writeText(identity.syncCode);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1400);
  };

  return (
    <section className="settings-view">
      <h1 className="settings-title">settings</h1>

      <div className="settings-section">
        <h2>appearance</h2>
        <p className="settings-note">
          The display name uses the six OpenCode letter shapes, so it can only be spelled with
          o, p, e, n, c, and d. It stays on this device.
        </p>
        <div className="settings-name">
          <AppNameField variant="inline" />
          <span className="settings-name__hint wall-mono">o p e n c d only</span>
        </div>
        <div className="settings-actions">
          <Link className="wall-button wall-button--quiet" href="/welcome" target="_blank">
            preview welcome page
          </Link>
        </div>
      </div>

      <div className="settings-section">
        <h2>pond</h2>
        <div className="settings-row">
          <span>drops on this device</span>
          <strong>{pinCount}</strong>
        </div>
        <div className="settings-row">
          <span>last sync</span>
          <strong>{lastSync ? new Date(lastSync).toLocaleTimeString() : "not yet"}</strong>
        </div>
        <div className="settings-row">
          <span>pond id</span>
          <code>{identity.boardId}</code>
        </div>
      </div>

      <div className="settings-section">
        <h2>sync</h2>
        <div className="code-slip">
          <code>{identity.syncCode}</code>
          <button type="button" className="wall-button wall-button--quiet" onClick={copy} aria-label="Copy sync code">
            {copied ? <Check size={15} strokeWidth={1.5} /> : <Clickon name="copy" size={13} />}
            {copied ? "copied" : "copy"}
          </button>
        </div>
        <p className="settings-note">
          Treat this like a password. Paste it into the extension or another browser to open the same pond.
        </p>
        <div className="settings-actions">
          <button type="button" className="wall-button" onClick={() => void onSync()} disabled={syncState === "syncing"}>
            {syncState === "syncing" ? <Loader2 size={15} className="spin" /> : <RefreshCw size={15} strokeWidth={1.5} />}
            sync now
          </button>
        </div>
      </div>

      <div className="settings-section">
        <h2>data</h2>
        <div className="settings-row">
          <span>export a plain JSON copy of this device</span>
          <button type="button" className="wall-button wall-button--quiet" onClick={onExport}>
            <Clickon name="download" size={13} /> export
          </button>
        </div>
      </div>

      <div className="settings-section settings-danger">
        <h2>disconnect</h2>
        <p className="settings-note">
          Remove this browser from the pond. The encrypted server copy stays until you delete it.
        </p>
        {confirming ? (
          <div className="settings-confirm">
            <p>Disconnect this browser and delete its local cache?</p>
            <div className="settings-actions">
              <button type="button" className="wall-button wall-button--danger" onClick={() => void onSignOut()}>
                <LogOut size={15} strokeWidth={1.5} /> disconnect
              </button>
              <button type="button" className="wall-button" onClick={() => setConfirming(false)}>
                cancel
              </button>
            </div>
          </div>
        ) : (
          <button type="button" className="wall-button wall-button--quiet danger-link" onClick={() => setConfirming(true)}>
            <LogOut size={15} strokeWidth={1.5} /> disconnect this browser
          </button>
        )}
      </div>
    </section>
  );
};
