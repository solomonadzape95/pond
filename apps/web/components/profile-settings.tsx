"use client";

import { tagCounts, type BoardIdentity, type ImportedBookmark, type Pin, type Pond } from "@pinboard/core";
import { ChevronDown, Loader2, Trash2 } from "lucide-react";
import Link from "next/link";
import { useId, useMemo, useState, type ReactNode } from "react";
import { useExtensionBridge } from "@/lib/client/extension";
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
  unlockedDek?: string | null;
  extensionInstalled?: boolean | null;
  pins?: Pin[];
  onImportBookmarks?: (bookmarks: ImportedBookmark[]) => Promise<{ added: number; skipped: number }>;
  onRenameTag?: (fromTag: string, toTag: string) => Promise<number>;
  onDeleteTag?: (tag: string) => Promise<number>;
  onSelectTag?: (tag: string) => void;
  autoTagRules?: string;
  onSaveAutoTagRules?: (rules: string) => void;
};

const THEME_SWATCHES: Record<ThemeId, readonly string[]> = {
  dark: ["#0d0d0d", "#141414", "#ffffff"],
  light: ["#ffffff", "#fafafa", "#0d0d0d"],
};

const pondBoardId = (pond: Pond): string =>
  pond.link.mode === "synced" ? pond.link.boardId : pond.id;

type CollapsibleSectionProps = {
  index: string;
  title: string;
  headingId: string;
  open: boolean;
  onToggle: () => void;
  meta?: ReactNode;
  children: ReactNode;
};

export const CollapsibleSection = ({
  index,
  title,
  headingId,
  open,
  onToggle,
  meta,
  children,
}: CollapsibleSectionProps) => {
  const panelId = `${headingId}-panel`;
  return (
    <section className={`${styles.section} ${styles.collapsible}`} aria-labelledby={headingId}>
      <h2 className={styles.sectionHeading}>
        <button
          type="button"
          id={headingId}
          aria-expanded={open}
          aria-controls={panelId}
          className={styles.sectionToggle}
          onClick={onToggle}
        >
          <span className={styles.index} aria-hidden="true">
            {index}
          </span>
          <span className={styles.title}>{title}</span>
          {meta ? <span className={styles.sectionMeta}>{meta}</span> : null}
          <ChevronDown
            size={14}
            strokeWidth={1.6}
            aria-hidden="true"
            className={`${styles.chevron} ${open ? styles.chevronOpen : ""}`}
          />
        </button>
      </h2>
      <div id={panelId} className={styles.sectionBody} hidden={!open}>
        {open ? children : null}
      </div>
    </section>
  );
};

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
  unlockedDek = null,
  extensionInstalled: extensionInstalledProp,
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
  const extension = useExtensionBridge();
  const extensionInstalled = extensionInstalledProp ?? extension.installed;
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
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({
    appearance: true,
  });
  const uniqueTagCount = useMemo(() => tagCounts(pins).length, [pins]);

  const toggleSection = (id: string) => {
    setOpenSections((current) => ({ ...current, [id]: !current[id] }));
  };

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
  const lifecycleShown = Boolean(account && onExportAccount && onDeleteAccount);
  const sectionIds = [
    "appearance",
    "extension",
    "sync",
    "data",
    "tags",
    "account",
    ...(devicesShown ? ["devices"] : []),
    ...(lifecycleShown ? ["export"] : []),
  ];
  const allOpen = sectionIds.every((id) => Boolean(openSections[id]));
  const toggleAll = () => {
    setOpenSections(allOpen ? {} : Object.fromEntries(sectionIds.map((id) => [id, true])));
  };

  return (
    <div className={styles.settings}>
      <div className={styles.sectionControls}>
        <button type="button" className={styles.sectionControlButton} onClick={toggleAll}>
          {allOpen ? "collapse all" : "expand all"}
        </button>
      </div>

      <CollapsibleSection
        index="01"
        title="appearance"
        headingId={`${baseId}-appearance`}
        open={Boolean(openSections.appearance)}
        onToggle={() => toggleSection("appearance")}
        meta={`${theme} · ${font}`}
      >
        <fieldset className={styles.field}>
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
          <div className={styles.fontGrid}>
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
      </CollapsibleSection>

      <CollapsibleSection
        index="02"
        title="extension"
        headingId={`${baseId}-extension`}
        open={Boolean(openSections.extension)}
        onToggle={() => toggleSection("extension")}
        meta={
          extension.updateAvailable
            ? `update · v${extension.latestVersion}`
            : extensionInstalled
              ? extension.installedVersion
                ? `v${extension.installedVersion} · installed`
                : "installed"
              : "chrome · firefox · edge"
        }
      >
        <p className={styles.note}>
          Save any page from your toolbar. It shares this pond, even without an account.
        </p>
        <GetExtension
          variant="list"
          className={styles.extensionList}
          helpDefaultOpen={extension.updateAvailable}
        />
      </CollapsibleSection>

      <CollapsibleSection
        index="03"
        title="sync"
        headingId={`${baseId}-sync`}
        open={Boolean(openSections.sync)}
        onToggle={() => toggleSection("sync")}
        meta={
          <span className={statusClass} role="status" aria-live="polite">
            <span className="wall-status__dot" aria-hidden="true" />
            {statusLabel}
          </span>
        }
      >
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
      </CollapsibleSection>

      <CollapsibleSection
        index="04"
        title="data"
        headingId={`${baseId}-data`}
        open={Boolean(openSections.data)}
        onToggle={() => toggleSection("data")}
        meta={`${pinCount} drops`}
      >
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

        <Link className={styles.adminLink} href="/docs">
          docs <span aria-hidden="true">→</span>
        </Link>{" "}
        <Link className={styles.adminLink} href="/privacy">
          privacy <span aria-hidden="true">→</span>
        </Link>{" "}
        <Link className={styles.adminLink} href="/admin" target="_blank" rel="noreferrer">
          open admin preview <span aria-hidden="true">↗</span>
        </Link>
      </CollapsibleSection>

      <CollapsibleSection
        index="05"
        title="tags & rules"
        headingId={`${baseId}-tags`}
        open={Boolean(openSections.tags)}
        onToggle={() => toggleSection("tags")}
        meta={`${uniqueTagCount} tags`}
      >
        <AutoTagRulesSection rules={autoTagRules} onSaveRules={onSaveAutoTagRules} />
        <TagManagerSection
          pins={pins}
          onRenameTag={onRenameTag}
          onDeleteTag={onDeleteTag}
          onSelectTag={onSelectTag}
        />
      </CollapsibleSection>

      <CollapsibleSection
        index="06"
        title="account"
        headingId={`${baseId}-account`}
        open={Boolean(openSections.account)}
        onToggle={() => toggleSection("account")}
      >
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
      </CollapsibleSection>

      {devicesShown && account ? (
        <CollapsibleSection
          index="07"
          title="devices"
          headingId={`${baseId}-devices`}
          open={Boolean(openSections.devices)}
          onToggle={() => toggleSection("devices")}
        >
          <DevicesSection
            index="07"
            headingId={`${baseId}-devices`}
            unlockedDek={unlockedDek}
            extensionInstalled={extensionInstalled}
            embedded
          />
        </CollapsibleSection>
      ) : null}

      {lifecycleShown && account && onExportAccount && onDeleteAccount ? (
        <CollapsibleSection
          index={devicesShown ? "08" : "07"}
          title="export & delete"
          headingId={`${baseId}-lifecycle`}
          open={Boolean(openSections.export)}
          onToggle={() => toggleSection("export")}
        >
          <AccountLifecycleSection
            index={devicesShown ? "08" : "07"}
            headingId={`${baseId}-lifecycle`}
            email={account.email}
            onExportAccount={onExportAccount}
            onDeleteAccount={onDeleteAccount}
            embedded
          />
        </CollapsibleSection>
      ) : null}
    </div>
  );
};
