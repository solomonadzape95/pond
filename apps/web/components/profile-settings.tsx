"use client";

import type { BoardIdentity, ImportedBookmark, Pin, Pond } from "@pinboard/core";
import { Loader2, Trash2 } from "lucide-react";
import Link from "next/link";
import { useId, useState } from "react";
import { FONTS, setFont, useFont } from "@/lib/client/font";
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
import { setSmartSearch, useSmartSearchChoice, useSmartSearchStatus } from "@/lib/client/semantic";
import { AccountLifecycleSection } from "./account-lifecycle-section";
import { AppNameField } from "./app-name-field";
import { AutoTagRulesSection } from "./auto-tag-rules-section";
import { DevicesSection } from "./devices-section";
import { GetExtension } from "./get-extension";
import { ImportExportSection } from "./import-export-section";
import { TagManagerSection } from "./tag-manager-section";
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
  semanticRemaining: number;
  pins?: Pin[];
  onImportBookmarks?: (bookmarks: ImportedBookmark[]) => Promise<{ added: number; skipped: number }>;
  onRenameTag?: (fromTag: string, toTag: string) => Promise<number>;
  onDeleteTag?: (tag: string) => Promise<number>;
  onSelectTag?: (tag: string) => void;
  autoTagRules?: string;
  onSaveAutoTagRules?: (rules: string) => void;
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
  if (kind === "local") return "not synced";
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
  semanticRemaining,
  pins = [],
  onImportBookmarks,
  onRenameTag,
  onDeleteTag,
  onSelectTag,
  autoTagRules = "",
  onSaveAutoTagRules,
}: ProfileSettingsProps) => {
  const baseId = useId();
  const theme = useTheme();
  const font = useFont();
  const grid = useGridPreference();
  const autoSync = useAutoSync();
  const smartChoice = useSmartSearchChoice();
  const smartStatus = useSmartSearchStatus();
  const smartOn = smartChoice === "on";
  const smartNote = !smartOn
    ? "Uses a small language model (about 20 MB, downloaded once) to find drops by meaning and suggest tags. It runs only in this browser."
    : smartStatus.state === "loading"
      ? `Downloading the model… ${Math.round(smartStatus.progress * 100)}%`
      : smartStatus.state === "error"
        ? "The model couldn't load. Search still works by words."
        : semanticRemaining > 0
          ? `Reading your drops… ${pinCount - semanticRemaining} of ${pinCount} done.`
          : "On. Search understands meaning, and new drops get suggested tags.";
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
  const devicesShown = syncKind === "account" && account !== null;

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

        <fieldset className={`${styles.field} ${styles.fieldSpaced}`}>
          <legend className={styles.fieldLabel}>font</legend>
          <div className={styles.themeGrid}>
            {FONTS.map((option) => (
              <label
                key={option.id}
                className={`${styles.themeOption} ${
                  font === option.id ? styles.themeOptionActive : ""
                }`}
              >
                <input
                  className="sr-only"
                  type="radio"
                  name={`${baseId}-font`}
                  value={option.id}
                  checked={font === option.id}
                  onChange={() => setFont(option.id)}
                />
                <span className={styles.themeCopy}>
                  <span className={styles.themeName}>{option.label}</span>
                  <span className={styles.themeNote}>{option.description}</span>
                </span>
                <span className={styles.themeMark} aria-hidden="true">
                  {font === option.id ? "in use" : ""}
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
              The faint grid behind your pond. Turn it off for a plainer background.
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
            ? "Your pond lives in this browser. Sign in to sync it across devices."
            : syncKind === "account"
              ? "Your drops are encrypted before they leave this browser. Only your recovery code or a passkey can unlock them."
              : "This pond opens with a sync code. Keep it private, like a password."}
        </p>

        {syncKind === "legacy" ? (
          <p className={styles.note}>
            Moving it into your account keeps every drop and gives you a recovery code. Browsers that still use the code stop syncing until they sign in.
          </p>
        ) : null}

        {syncKind === "account" ? (
          <>
            <p className={styles.note}>
              Your recovery code was shown once, when you set up sync. Keep it somewhere safe.
            </p>
            <p className={styles.note}>
              {locked
                ? "Locked on this browser. Unlock it with your recovery code."
                : "Unlocked on this browser."}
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
                "not yet"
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
              sync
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
                  {account ? "move into my account" : "sign in to move it into an account"}
                </button>
              ) : null}
              {locked ? (
                <button type="button" className="wall-button" onClick={onUnlock}>
                  <AnimatedIcon name="lock" size={18} />
                  unlock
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

        <div className={styles.gridRow}>
          <div className={styles.gridCopy}>
            <span className={styles.fieldLabel} id={`${baseId}-smart`}>
              smart search
            </span>
            <p className={styles.note} id={`${baseId}-smart-note`} role="status">
              {smartNote}
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={smartOn}
            aria-labelledby={`${baseId}-smart`}
            aria-describedby={`${baseId}-smart-note`}
            className={styles.switch}
            onClick={() => setSmartSearch(smartOn ? "off" : "on")}
          >
            <span className={styles.switchTrack} aria-hidden="true">
              <span className={styles.switchThumb} />
            </span>
            <span className={styles.switchLabel}>{smartOn ? "on" : "off"}</span>
          </button>
        </div>

        <dl className={styles.rows}>
          <div className={styles.row}>
            <dt>drops</dt>
            <dd>{pinCount}</dd>
          </div>
        </dl>

        <ImportExportSection
          pins={pins}
          onExportJson={onExport}
          onImportBookmarks={onImportBookmarks}
        />

        <div className={styles.actions}>
          <button
            type="button"
            className="wall-button"
            onClick={() => void onDeleteLocalCopy()}
          >
            <Trash2 size={15} strokeWidth={1.5} />
            {syncKind === "local" ? "delete pond" : "delete from this browser"}
          </button>
        </div>
        <p className={styles.note}>
          {syncKind === "local"
            ? "Deleting it removes every drop for good."
            : "Deleting it only clears this browser. Your synced pond stays safe."}
        </p>

        <div className={styles.extensionRow}>
          <span className={styles.fieldLabel}>browser extension</span>
          <p className={styles.note}>
            Save any page from your toolbar. It shares this pond, even without an account.
          </p>
          <GetExtension variant="list" className={styles.extensionList} />
        </div>

        <Link className={styles.adminLink} href="/privacy">
          privacy <span aria-hidden="true">→</span>
        </Link>{" "}
        <Link className={styles.adminLink} href="/admin" target="_blank" rel="noreferrer">
          open admin preview <span aria-hidden="true">↗</span>
        </Link>
      </section>

      <section className={styles.section} aria-labelledby={`${baseId}-tags`}>
        <header className={styles.sectionHead}>
          <span className={styles.index} aria-hidden="true">
            04
          </span>
          <h2 className={styles.title} id={`${baseId}-tags`}>
            tags &amp; rules
          </h2>
        </header>

        <AutoTagRulesSection rules={autoTagRules} onSaveRules={onSaveAutoTagRules} />
        <TagManagerSection
          pins={pins}
          onRenameTag={onRenameTag}
          onDeleteTag={onDeleteTag}
          onSelectTag={onSelectTag}
        />
      </section>

      <section className={styles.section} aria-labelledby={`${baseId}-account`}>
        <header className={styles.sectionHead}>
          <span className={styles.index} aria-hidden="true">
            05
          </span>
          <h2 className={styles.title} id={`${baseId}-account`}>
            account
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
                ? "this browser only"
                : syncKind === "account"
                  ? locked
                    ? "locked"
                    : "unlocked"
                  : "sync code"}
            </dd>
          </div>
          {syncKind === "account" ? (
            <div className={styles.row}>
              <dt>recovery code</dt>
              <dd>shown once, when you set up sync</dd>
            </div>
          ) : null}
        </dl>

        <p className={styles.note}>
          {syncKind === "local"
            ? "Not connected to an account. Press sync to sign in and sync it."
            : syncKind === "account"
              ? "Sign out from the overview tab. Your drops stay on this browser."
              : "This pond opens with a sync code. Anyone with the code can open it."}
        </p>
      </section>

      {devicesShown && account ? (
        <DevicesSection index="06" headingId={`${baseId}-devices`} />
      ) : null}

      {account && onExportAccount && onDeleteAccount ? (
        <AccountLifecycleSection
          index={devicesShown ? "07" : "06"}
          headingId={`${baseId}-lifecycle`}
          email={account.email}
          onExportAccount={onExportAccount}
          onDeleteAccount={onDeleteAccount}
        />
      ) : null}
    </div>
  );
};
