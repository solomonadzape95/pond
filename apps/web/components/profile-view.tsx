"use client";

import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import { ArrowLeft, Loader2, LogOut } from "lucide-react";
import type { BoardIdentity, ImportedBookmark, Pin, Pond } from "@pinboard/core";
import { AnimatedIcon } from "./animated-icon";
import { ProfileSettings } from "./profile-settings";
import { Wordmark } from "./wordmark";
import styles from "./profile-view.module.css";

export type ProfileSyncKind = "local" | "account" | "legacy";
export type ProfileSyncState = "off" | "idle" | "syncing" | "error";

const TABS = ["overview", "settings"] as const;
type Tab = (typeof TABS)[number];

type ProfileViewProps = {
  pond: Pond;
  syncKind: ProfileSyncKind;
  account: { email: string; name?: string | null } | null;
  identity: BoardIdentity | null;
  locked: boolean;
  pins: Pin[];
  lastSync: number | null;
  syncState: ProfileSyncState;
  syncError: string | null;
  onBack: () => void;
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
  onSignOut: (() => Promise<void>) | null;
  onOpenPin: (pin: Pin) => void;
  onSelectTag?: (tag: string) => void;
  onImportBookmarks?: (bookmarks: ImportedBookmark[]) => Promise<{ added: number; skipped: number }>;
  onRenameTag?: (fromTag: string, toTag: string) => Promise<number>;
  onDeleteTag?: (tag: string) => Promise<number>;
  autoTagRules?: string;
  onSaveAutoTagRules?: (rules: string) => void;
};

const formatDate = (timestamp: number | null): string => {
  if (!timestamp) return "—";
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
};

const formatDateTime = (timestamp: number | null): string => {
  if (!timestamp) return "not yet";
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return "not yet";
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
};

type Counted = {
  label: string;
  count: number;
};

const rank = (counts: Map<string, number>, limit: number): Counted[] =>
  [...counts.entries()]
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
    .slice(0, limit);

const syncLabelOf = (
  kind: ProfileSyncKind,
  locked: boolean,
  state: ProfileSyncState,
  lastSync: number | null,
): string => {
  if (kind === "local") return "not synced";
  if (locked) return "locked";
  if (state === "error") return "offline";
  if (state === "syncing") return "syncing";
  if (lastSync) return "synced";
  return kind === "legacy" ? "legacy code" : "ready";
};

const pondBoardId = (pond: Pond): string =>
  pond.link.mode === "synced" ? pond.link.boardId : pond.id;

export const ProfileView = ({
  pond,
  syncKind,
  account,
  identity,
  locked,
  pins,
  lastSync,
  syncState,
  syncError,
  onBack,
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
  unlockedDek,
  extensionInstalled,
  onSignOut,
  onOpenPin,
  onSelectTag,
  onImportBookmarks,
  onRenameTag,
  onDeleteTag,
  autoTagRules,
  onSaveAutoTagRules,
}: ProfileViewProps) => {
  const [tab, setTab] = useState<Tab>("overview");
  const [confirmingLeave, setConfirmingLeave] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const stats = useMemo(() => {
    const domains = new Map<string, number>();
    const words = new Map<string, number>();
    let first: number | null = null;
    let last: number | null = null;

    for (const pin of pins) {
      const domain = pin.domain?.trim();
      if (domain) domains.set(domain, (domains.get(domain) ?? 0) + 1);

      for (const tag of new Set(pin.tags)) {
        const word = tag.trim();
        if (word) words.set(word, (words.get(word) ?? 0) + 1);
      }

      if (Number.isFinite(pin.createdAt)) {
        if (first === null || pin.createdAt < first) first = pin.createdAt;
        if (last === null || pin.createdAt > last) last = pin.createdAt;
      }
    }

    return {
      total: pins.length,
      domains: domains.size,
      words: words.size,
      first,
      last,
      topDomains: rank(domains, 5),
      topWords: rank(words, 5),
      recent: [...pins].sort((a, b) => b.createdAt - a.createdAt).slice(0, 5),
    };
  }, [pins]);

  const domainMax = stats.topDomains[0]?.count ?? 1;

  const syncTone =
    syncState === "error"
      ? styles.toneRose
      : locked || syncKind === "local" || syncState === "syncing"
        ? styles.toneAmber
        : styles.toneMint;
  const syncLabel = syncLabelOf(syncKind, locked, syncState, lastSync);

  const selectTab = (index: number) => {
    const next = TABS[index];
    setTab(next);
    tabRefs.current[index]?.focus();
  };

  const onTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (event.key === "ArrowRight") {
      event.preventDefault();
      selectTab((index + 1) % TABS.length);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      selectTab((index - 1 + TABS.length) % TABS.length);
    } else if (event.key === "Home") {
      event.preventDefault();
      selectTab(0);
    } else if (event.key === "End") {
      event.preventDefault();
      selectTab(TABS.length - 1);
    }
  };

  const leave = async () => {
    if (!onSignOut) return;
    setLeaving(true);
    try {
      await onSignOut();
    } finally {
      setLeaving(false);
    }
  };

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <button
          type="button"
          className={styles.back}
          onClick={onBack}
          aria-label="Back to your pond"
        >
          <ArrowLeft size={15} strokeWidth={1.5} aria-hidden="true" />
          <span className={styles.backLabel}>back to your pond</span>
        </button>

        <button type="button" className={styles.brand} onClick={onBack} aria-label="Back to your pond">
          <Wordmark compact />
        </button>
      </header>

      <main className={styles.main}>
        <div className={styles.hero}>
          <h1 className={styles.title}>Profile</h1>
        </div>

        <div className={styles.tabs} role="tablist" aria-label="Profile sections">
          {TABS.map((name, index) => {
            const active = tab === name;
            return (
              <button
                key={name}
                ref={(node) => {
                  tabRefs.current[index] = node;
                }}
                type="button"
                role="tab"
                id={`profile-tab-${name}`}
                aria-selected={active}
                aria-controls={`profile-panel-${name}`}
                tabIndex={active ? 0 : -1}
                data-index={String(index + 1).padStart(2, "0")}
                className={`${styles.tab} ${active ? styles.tabActive : ""}`}
                onClick={() => setTab(name)}
                onKeyDown={(event) => onTabKeyDown(event, index)}
              >
                {name}
              </button>
            );
          })}
        </div>

        <section
          role="tabpanel"
          id="profile-panel-overview"
          aria-labelledby="profile-tab-overview"
          className={styles.panel}
          hidden={tab !== "overview"}
        >
          <div className={styles.stats}>
            <article className={`${styles.stat} ${styles.statTotal}`}>
              <span className={styles.statLabel}>drops kept</span>
              <strong className={`${styles.statValue} ${styles.statTotalValue}`}>{stats.total}</strong>
              <span className={styles.statNote}>in this pond</span>
            </article>
            <article className={styles.stat}>
              <span className={styles.statLabel}>unique words</span>
              <strong className={styles.statValue}>{stats.words}</strong>
              <span className={styles.statNote}>tags that surfaced</span>
            </article>
            <article className={styles.stat}>
              <span className={styles.statLabel}>domains</span>
              <strong className={styles.statValue}>{stats.domains}</strong>
              <span className={styles.statNote}>places you kept</span>
            </article>
            <article className={styles.stat}>
              <span className={styles.statLabel}>first drop</span>
              <strong className={`${styles.statValue} ${styles.statDateValue}`}>{formatDate(stats.first)}</strong>
              <span className={styles.statNote}>the pond begins</span>
            </article>
            <article className={styles.stat}>
              <span className={styles.statLabel}>last drop</span>
              <strong className={`${styles.statValue} ${styles.statDateValue}`}>{formatDate(stats.last)}</strong>
              <span className={styles.statNote}>most recent ripple</span>
            </article>
          </div>

          <div className={styles.columns}>
            <section className={styles.section} aria-labelledby="profile-domains">
              <header className={styles.sectionHead}>
                <h2 id="profile-domains">top domains</h2>
                <span className={styles.sectionMeta}>{stats.domains} total</span>
              </header>

              {stats.topDomains.length ? (
                <ol className={styles.rankList}>
                  {stats.topDomains.map((domain, index) => (
                    <li key={domain.label} className={styles.rankRow}>
                      <span className={styles.rankIndex}>{String(index + 1).padStart(2, "0")}</span>
                      <span className={styles.rankLabel}>{domain.label}</span>
                      <span className={styles.rankCount}>{domain.count}</span>
                      <span
                        className={styles.rankBar}
                        style={{ width: `${Math.max(8, (domain.count / domainMax) * 100)}%` }}
                        aria-hidden="true"
                      />
                    </li>
                  ))}
                </ol>
              ) : (
                <p className={styles.empty}>no sites yet. save something first.</p>
              )}
            </section>

            <section className={styles.section} aria-labelledby="profile-words">
              <header className={styles.sectionHead}>
                <h2 id="profile-words">top words</h2>
                <span className={styles.sectionMeta}>{stats.words} unique</span>
              </header>

              {stats.topWords.length ? (
                <ul className={styles.wordCloud}>
                  {stats.topWords.map((word) => (
                    <li key={word.label}>
                      {onSelectTag ? (
                        <button
                          type="button"
                          className="wall-tag"
                          onClick={() => onSelectTag(word.label)}
                          title={`Show drops tagged #${word.label}`}
                        >
                          <span className="wall-tag__hash" aria-hidden="true">
                            #
                          </span>
                          <span className="wall-tag__label">{word.label}</span>
                          <span className="wall-tag__count">{word.count}</span>
                        </button>
                      ) : (
                        <span className="wall-tag">
                          <span className="wall-tag__hash" aria-hidden="true">
                            #
                          </span>
                          <span className="wall-tag__label">{word.label}</span>
                          <span className="wall-tag__count">{word.count}</span>
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className={styles.empty}>no words have surfaced yet.</p>
              )}
            </section>
          </div>

          <section className={styles.sync} aria-labelledby="profile-sync">
            <div>
              <h2 id="profile-sync" className={styles.sectionKicker}>
                sync
              </h2>
              <p className={styles.syncState}>
                <span className={`${styles.syncDot} ${syncTone}`} aria-hidden="true" />
                {syncLabel}
              </p>
              {syncError ? (
                <p className={styles.syncError} role="alert">
                  {syncError}
                  {syncKind !== "local" && !locked ? (
                    <button type="button" className={styles.retry} onClick={() => void onSync()}>
                      retry
                    </button>
                  ) : null}
                </p>
              ) : null}

              {syncKind === "local" ? (
                <p className={styles.syncNote}>
                  Your pond lives in this browser. Nothing leaves it until you sign in and sync.
                </p>
              ) : null}

              {syncKind === "account" && locked ? (
                <p className={styles.syncNote}>
                  Your pond is locked on this browser. Unlock it with your recovery code to sync. Your drops are still here.
                </p>
              ) : null}

              {syncKind === "legacy" ? (
                <p className={styles.syncNote}>
                  This pond opens with a sync code. You can move it into your account from settings.
                </p>
              ) : null}

              <div className={styles.syncActions}>
                {syncKind === "local" ? (
                  <button type="button" className="wall-button" onClick={onSyncThisPond}>
                    <AnimatedIcon name="lock" size={18} />
                    sync
                  </button>
                ) : null}

                {syncKind === "account" && locked ? (
                  <button type="button" className="wall-button" onClick={onUnlock}>
                    <AnimatedIcon name="lock" size={18} />
                    unlock
                  </button>
                ) : null}

                {syncKind !== "local" && !locked ? (
                  <button
                    type="button"
                    className="wall-button"
                    onClick={() => void onSync()}
                    disabled={syncState === "syncing"}
                  >
                    {syncState === "syncing" ? (
                      <Loader2 size={14} className="spin" aria-hidden="true" />
                    ) : null}
                    {syncState === "syncing" ? "syncing…" : "sync now"}
                  </button>
                ) : null}
              </div>
            </div>

            <dl className={styles.syncMeta}>
              {account ? (
                <>
                  <dt>signed in</dt>
                  <dd title={account.email}>{account.email}</dd>
                </>
              ) : null}
              {syncKind === "legacy" ? (
                <>
                  <dt>sync code</dt>
                  <dd>{identity ? "saved in this browser" : "missing"}</dd>
                </>
              ) : null}
              <dt>{syncKind === "local" ? "storage" : "last sync"}</dt>
              <dd>
                {syncKind === "local" ? "this device" : formatDateTime(lastSync)}
              </dd>
              <dt>pond id</dt>
              <dd>
                <code title={pondBoardId(pond)}>{pondBoardId(pond)}</code>
              </dd>
            </dl>
          </section>

          <section className={styles.section} aria-labelledby="profile-recent">
            <header className={styles.sectionHead}>
              <h2 id="profile-recent">recent drops</h2>
              <span className={styles.sectionMeta}>newest first</span>
            </header>

            {stats.recent.length ? (
              <ul className={styles.recentList}>
                {stats.recent.map((pin, index) => (
                  <li key={pin.id}>
                    <button type="button" className={styles.recentRow} onClick={() => onOpenPin(pin)}>
                      <span className={styles.recentIndex}>{String(index + 1).padStart(2, "0")}</span>
                      <span className={styles.recentText}>
                        <span className={styles.recentTitle}>{pin.title?.trim() || pin.domain || pin.url}</span>
                        <span className={styles.recentDomain}>{pin.domain || "untitled"}</span>
                      </span>
                      <span className={styles.recentDate}>{formatDate(pin.createdAt)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className={styles.empty}>nothing saved yet.</p>
            )}
          </section>

          {onSignOut ? (
            <section className={styles.leave} aria-labelledby="profile-leave">
              <div>
                <h2 id="profile-leave" className={styles.leaveTitle}>
                  sign out
                </h2>
                <p className={styles.leaveCopy}>
                  {syncKind === "account"
                    ? "Sign out of this account on this browser. Your local ponds and every drop stay on this device. This synced pond's local cache stays here, locked, until you sign in again or enter its recovery code."
                    : syncKind === "local"
                      ? "Sign out on this browser. Your drops stay here."
                      : "Sign out on this browser. Your drops and sync code stay here."}
                </p>
              </div>

              {confirmingLeave ? (
                <div className={styles.leaveConfirm} role="group" aria-labelledby="profile-leave">
                  <p>Sign out? Nothing is deleted.</p>
                  <button
                    type="button"
                    className={styles.dangerButton}
                    onClick={() => void leave()}
                    disabled={leaving}
                  >
                    {leaving ? <Loader2 size={14} className="spin" /> : <LogOut size={14} strokeWidth={1.6} />}
                    {leaving ? "signing out…" : "sign out"}
                  </button>
                  <button
                    type="button"
                    className={styles.cancelButton}
                    onClick={() => setConfirmingLeave(false)}
                    disabled={leaving}
                  >
                    stay
                  </button>
                </div>
              ) : (
                <button type="button" className={styles.leaveButton} onClick={() => setConfirmingLeave(true)}>
                  <LogOut size={14} strokeWidth={1.6} aria-hidden="true" />
                  sign out
                </button>
              )}
            </section>
          ) : null}
        </section>

        <section
          role="tabpanel"
          id="profile-panel-settings"
          aria-labelledby="profile-tab-settings"
          className={`${styles.panel} ${styles.settingsPanel}`}
          hidden={tab !== "settings"}
        >
          <ProfileSettings
            pond={pond}
            syncKind={syncKind}
            account={account}
            identity={identity}
            locked={locked}
            pinCount={stats.total}
            lastSync={lastSync}
            syncState={syncState}
            onSync={onSync}
            onUnlock={onUnlock}
            onSyncThisPond={onSyncThisPond}
            onClaimLegacy={onClaimLegacy}
            onAddPasskey={onAddPasskey}
            onDeleteLocalCopy={onDeleteLocalCopy}
            onExportAccount={onExportAccount}
            onDeleteAccount={onDeleteAccount}
            onExport={onExport}
            semanticRemaining={semanticRemaining}
            unlockedDek={unlockedDek}
            extensionInstalled={extensionInstalled}
            pins={pins}
            onImportBookmarks={onImportBookmarks}
            onRenameTag={onRenameTag}
            onDeleteTag={onDeleteTag}
            onSelectTag={onSelectTag}
            autoTagRules={autoTagRules}
            onSaveAutoTagRules={onSaveAutoTagRules}
          />
        </section>
      </main>
    </div>
  );
};
