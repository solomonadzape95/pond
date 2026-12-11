"use client";

import type { BoardIdentity, Pond } from "@pinboard/core";
import { Loader2, Trash2 } from "lucide-react";
import Link from "next/link";
import { useId, useState } from "react";
import { relativeTime } from "@/lib/client/format";
import {
  THEMES,
  setGrid,
  setTheme,
  useGridPreference,
  useTheme,
  type ThemeId,
} from "@/lib/client/theme";
import { AnimatedIcon } from "./animated-icon";
import { setAutoSync, useAutoSync } from "@/lib/client/auto-sync";
import { AccountLifecycleSection } from "./account-lifecycle-section";
import { AppNameField } from "./app-name-field";
import { DevicesSection } from "./devices-section";
import { Clickon } from "./icon";
import type { ProfileSyncKind, ProfileSyncState } from "./profile-view";
import styles from "./profile-settings.module.css";

export type ProfileSettingsProps = {
  pond: Pond;
  syncKind: ProfileSyncKind;
  account: { email: string; name?: string | null } | null;
  identity: BoardIdentity | null;
  locked: boolean;
  pinCount: number;
  lastSync: number | null;
  syncState: ProfileSyncState;
  onSync: () => Promise<void>;
  onUnlock: () => void;
  onSyncThisPond: () => void;
  onClaimLegacy: () => Promise<void>;
  onAddPasskey: (() => Promise<void>) | null;
  onDeleteLocalCopy: () => Promise<void>;
  onExportAccount: (() => Promise<void>) | null;
  onDeleteAccount: (() => Promise<void>) | null;
  onExport: () => void;
};

const THEME_SWATCHES: Record<ThemeId, readonly string[]> = {
  midnight: ["#08090a", "#6f8cff", "#7bd8b0"],
  light: ["#f3f0e8", "#3f59d8", "#1f8061"],
  ember: ["#0c0907", "#f2b544", "#e38d7a"],
  tide: ["#060b0e", "#63b3f0", "#79ddc2"],
};

const pondBoardId = (pond: Pond): string =>
  pond.link.mode === "synced" ? pond.link.boardId : pond.id;

const statusLabelOf = (
  kind: ProfileSyncKind,
  locked: boolean,
  state: ProfileSyncState,
  lastSync: number | null,
): string => {
  if (kind === "local") return "local only";
  if (locked) return "locked";
  if (state === "syncing") return "syncing";
  if (state === "error") return "sync failed";
  if (lastSync !== null) return "synced";
  return kind === "legacy" ? "legacy" : "ready";
};

export const ProfileSettings = ({
  pond,
  syncKind,
  account,
  identity,
  locked,
  pinCount,
  lastSync,
  syncState,
  onSync,
  onUnlock,
  onSyncThisPond,
  onClaimLegacy,
  onAddPasskey,
  onDeleteLocalCopy,
  onExportAccount,
  onDeleteAccount,
  onExport,
}: ProfileSettingsProps) => {
  const baseId = useId();
  const theme = useTheme();
  const grid = useGridPreference();
  const autoSync = useAutoSync();
  const [copied, setCopied] = useState(false);
  const [claiming, setClaiming] = useState(false);
  const [addingPasskey, setAddingPasskey] = useState(false);

  const addPasskey = async () => {
    if (!onAddPasskey) return;
    setAddingPasskey(true);
    try {
      await onAddPasskey();
    } finally {
      setAddingPasskey(false);
    }
  };

  const claim = async () => {
    setClaiming(true);
    try {
      await onClaimLegacy();
    } finally {
      setClaiming(false);
    }
  };

  const copy = async () => {
    if (!identity) return;
    try {
      await navigator.clipboard.writeText(identity.syncCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    } catch {
      // Clipboard access can be denied; the code stays selectable by hand.
    }
  };

  const statusClass =
    syncKind === "local" || locked
      ? "wall-status"
      : syncState === "syncing"
        ? "wall-status wall-status--busy"
        : syncState === "error"
          ? "wall-status wall-status--error"
          : lastSync !== null
            ? "wall-status wall-status--ok"
            : "wall-status";
  const statusLabel = statusLabelOf(syncKind, locked, syncState, lastSync);

  return (
    <div className={styles.settings}>
      <section className={styles.section} aria-labelledby={`${baseId}-appearance`}>
        <header className={styles.sectionHead}>
          <span className={styles.index} aria-hidden="true">
            01
          </span>
          <h2 className={styles.title} id={`${baseId}-appearance`}>
            appearance
          </h2>
        </header>

        <div className={styles.field}>
          <p className={styles.fieldLabel}>display name</p>
          <div className={styles.nameRow}>
            <AppNameField variant="inline" />
            <span className={styles.nameHint}>o p e n c d only</span>
          </div>
          <p className={styles.note}>
            The display face only carries six letter shapes, so the name can be spelled with
            o, p, e, n, c, and d. It stays on this device.
          </p>
        </div>

        <fieldset className={`${styles.field} ${styles.fieldSpaced}`}>
          <legend className={styles.fieldLabel}>theme</legend>
          <div className={styles.themeGrid}>
            {THEMES.map((option) => (
              <label
                key={option.id}
                className={`${styles.themeOption} ${
                  theme === option.id ? styles.themeOptionActive : ""
                }`}
              >
                <input
                  className="sr-only"
                  type="radio"
                  name={`${baseId}-theme`}
                  value={option.id}
                  checked={theme === option.id}
                  onChange={() => setTheme(option.id)}
                />
                <span className={styles.swatchRow} aria-hidden="true">
                  {THEME_SWATCHES[option.id].map((color) => (
                    <span
                      key={color}
                      className={styles.swatch}
                      style={{ backgroundColor: color }}
                    />
                  ))}
                </span>
                <span className={styles.themeCopy}>
                  <span className={styles.themeName}>{option.label}</span>
                  <span className={styles.themeNote}>{option.description}</span>
                </span>
                <span className={styles.themeMark} aria-hidden="true">
                  {theme === option.id ? "in use" : ""}
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        <div className={styles.gridRow}>
          <div className={styles.gridCopy}>
            <span className={styles.fieldLabel} id={`${baseId}-grid`}>
              background grid
            </span>
            <p className={styles.note} id={`${baseId}-grid-note`}>
              The faint 88px grid under the pond and landing. Turn it off for a
              quieter ground.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={grid === "on"}
            aria-labelledby={`${baseId}-grid`}
            aria-describedby={`${baseId}-grid-note`}
            className={styles.switch}
            onClick={() => setGrid(grid === "on" ? "off" : "on")}
          >
            <span className={styles.switchTrack} aria-hidden="true">
              <span className={styles.switchThumb} />
            </span>
            <span className={styles.switchLabel}>{grid === "on" ? "on" : "off"}</span>
          </button>
        </div>
      </section>

      <section className={styles.section} aria-labelledby={`${baseId}-sync`}>
        <header className={styles.sectionHead}>
          <span className={styles.index} aria-hidden="true">
            02
          </span>
          <h2 className={styles.title} id={`${baseId}-sync`}>
            sync
          </h2>
          <span className={`${statusClass} ${styles.status}`} role="status" aria-live="polite">
            <span className="wall-status__dot" aria-hidden="true" />
            {statusLabel}
          </span>
        </header>

        {syncKind === "legacy" && identity ? (
          <div className={styles.codeSlip}>
            <code className={styles.code}>{identity.syncCode}</code>
            <button
              type="button"
              className={`wall-button ${styles.copyButton}`}
              onClick={() => void copy()}
              aria-label={copied ? "Sync code copied" : "Copy sync code"}
            >
              {copied ? (
                <AnimatedIcon name="check" size={18} play="once" />
              ) : (
                <AnimatedIcon name="copy" size={18} />
              )}
              {copied ? "copied" : "copy"}
            </button>
          </div>
        ) : null}

        <p className={styles.note}>
          {syncKind === "local"
            ? "This pond is saved on this device only. Syncing needs an account and a sealed pond key."
            : syncKind === "account"
              ? "This device holds a sealed copy of the pond key. Account sign-in restores access to the account, not the pond key."
              : "This is a legacy sync-code pond. Treat the code like a password; anyone who has it can open the same drops."}
        </p>

        {syncKind === "legacy" ? (
          <p className={styles.note}>
            Moving it into an account keeps every drop and the same encryption key, gives you a
            recovery code, and lets the extension connect without a sync code. Devices that still
            use the old code stop syncing until they sign in.
          </p>
        ) : null}

        {syncKind === "account" ? (
          <>
            <p className={styles.note}>
              A recovery code was shown once when this pond was created. Keep it somewhere safe;
              password resets never change the pond key.
            </p>
            <p className={styles.note}>
              {locked
                ? "The key is locked on this browser. Use the recovery code to unlock it."
                : "The key is unlocked for this session, so sync can run."}
            </p>
          </>
        ) : null}

        <div className={`${styles.gridRow} ${styles.fieldSpaced}`}>
          <div className={styles.gridCopy}>
            <span className={styles.fieldLabel} id={`${baseId}-autosync`}>
              sync automatically
            </span>
            <p className={styles.note} id={`${baseId}-autosync-note`}>
              When you&apos;re signed in, new drops sync in the background. Turn it off to sync
              only when you press sync.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={autoSync}
            aria-labelledby={`${baseId}-autosync`}
            aria-describedby={`${baseId}-autosync-note`}
            className={styles.switch}
            onClick={() => setAutoSync(!autoSync)}
          >
            <span className={styles.switchTrack} aria-hidden="true">
              <span className={styles.switchThumb} />
            </span>
            <span className={styles.switchLabel}>{autoSync ? "on" : "off"}</span>
          </button>
        </div>

        <dl className={styles.rows}>
          {account ? (
            <div className={styles.row}>
              <dt>signed in</dt>
              <dd title={account.email}>{account.email}</dd>
            </div>
          ) : null}
          <div className={styles.row}>
            <dt>last sync</dt>
            <dd>
              {syncKind === "local" ? (
                "never — local only"
              ) : lastSync !== null ? (
                <span title={new Date(lastSync).toLocaleString()}>
                  {relativeTime(lastSync)}
                </span>
              ) : (
                "not yet"
              )}
            </dd>
          </div>
          <div className={styles.row}>
            <dt>pond id</dt>
            <dd>{pondBoardId(pond)}</dd>
          </div>
        </dl>

        <div className={styles.actions}>
          {syncKind === "local" ? (
            <button
              type="button"
              className="wall-button"
              onClick={onSyncThisPond}
            >
              <AnimatedIcon name="lock" size={18} />
              sync this pond
            </button>
          ) : (
            <>
              {syncKind === "legacy" ? (
                <button
                  type="button"
                  className="wall-button"
                  onClick={() => void claim()}
                  disabled={claiming}
                >
                  {claiming ? (
                    <Loader2 size={15} className="spin" />
                  ) : (
                    <AnimatedIcon name="lock" size={18} />
                  )}
                  {account ? "move into my account" : "sign in to move into an account"}
                </button>
              ) : null}
              {locked ? (
                <button type="button" className="wall-button" onClick={onUnlock}>
                  <AnimatedIcon name="lock" size={18} />
                  unlock with recovery code
                </button>
              ) : (
                <button
                  type="button"
                  className="wall-button"
                  onClick={() => void onSync()}
                  disabled={syncState === "syncing"}
                >
                  {syncState === "syncing" ? (
                    <Loader2 size={15} className="spin" />
                  ) : (
                    <AnimatedIcon name="sync" size={18} />
                  )}
                  sync now
                </button>
              )}
              {onAddPasskey ? (
                <button
                  type="button"
                  className="wall-button"
                  onClick={() => void addPasskey()}
                  disabled={addingPasskey}
                >
                  {addingPasskey ? (
                    <Loader2 size={15} className="spin" />
                  ) : (
                    <AnimatedIcon name="lock" size={18} />
                  )}
                  add a passkey
                </button>
              ) : null}
            </>
          )}
        </div>

        {onAddPasskey ? (
          <p className={styles.note}>
            A passkey can unlock this pond on a new device instead of typing the recovery code. It
            needs a browser and passkey provider with PRF support; the recovery code keeps working
            either way.
          </p>
        ) : null}
      </section>

      <section className={styles.section} aria-labelledby={`${baseId}-data`}>
        <header className={styles.sectionHead}>
          <span className={styles.index} aria-hidden="true">
            03
          </span>
          <h2 className={styles.title} id={`${baseId}-data`}>
            data
          </h2>
        </header>

        <dl className={styles.rows}>
          <div className={styles.row}>
            <dt>drops on this device</dt>
            <dd>{pinCount}</dd>
          </div>
        </dl>

        <div className={styles.actions}>
          <button type="button" className="wall-button" onClick={onExport}>
            <Clickon name="download" size={13} />
            export json
          </button>
          <button
            type="button"
            className="wall-button"
            onClick={() => void onDeleteLocalCopy()}
          >
            <Trash2 size={15} strokeWidth={1.5} />
            {syncKind === "local" ? "delete this pond" : "delete local copy"}
          </button>
        </div>
        <p className={styles.note}>
          Export is a plain copy of this device&apos;s drops. It contains no sync code, recovery
          code, or encryption keys.{" "}
          {syncKind === "local"
            ? "Deleting a local pond removes it for good; it exists nowhere else."
            : "Deleting the local copy only clears this browser. The synced copy stays on the server."}
        </p>

        <Link className={styles.adminLink} href="/admin" target="_blank" rel="noreferrer">
          open admin preview <span aria-hidden="true">↗</span>
        </Link>
      </section>

      <section className={styles.section} aria-labelledby={`${baseId}-account`}>
        <header className={styles.sectionHead}>
          <span className={styles.index} aria-hidden="true">
            04
          </span>
          <h2 className={styles.title} id={`${baseId}-account`}>
            account / device
          </h2>
        </header>

        <dl className={styles.rows}>
          {account ? (
            <div className={styles.row}>
              <dt>signed in</dt>
              <dd title={account.email}>{account.email}</dd>
            </div>
          ) : null}
          <div className={styles.row}>
            <dt>pond id</dt>
            <dd>{pondBoardId(pond)}</dd>
          </div>
          <div className={styles.row}>
            <dt>this browser</dt>
            <dd>
              {syncKind === "local"
                ? "local copy"
                : syncKind === "account"
                  ? locked
                    ? "sealed key (locked)"
                    : "sealed key (unlocked)"
                  : "legacy local copy"}
            </dd>
          </div>
          {syncKind === "account" ? (
            <div className={styles.row}>
              <dt>recovery code</dt>
              <dd>shown once at creation</dd>
            </div>
          ) : null}
        </dl>

        <p className={styles.note}>
          {syncKind === "local"
            ? "There is no account attached to this pond. Use “sync this pond” when you want to upgrade it or merge it into an account pond."
            : syncKind === "account"
              ? "Sign out lives on the overview tab. It leaves every pin and this device's sealed key in place; the synced pond stays locked until you sign in again or enter the recovery code."
              : "This is a legacy sync-code pond. The code is the only key; account sign-in does not change it."}
        </p>
      </section>

      {syncKind === "account" && account ? (
        <DevicesSection index="05" headingId={`${baseId}-devices`} />
      ) : null}

      {account && onExportAccount && onDeleteAccount ? (
        <AccountLifecycleSection
          index={syncKind === "account" ? "06" : "05"}
          headingId={`${baseId}-lifecycle`}
          email={account.email}
          onExportAccount={onExportAccount}
          onDeleteAccount={onDeleteAccount}
        />
      ) : null}
    </div>
  );
};
