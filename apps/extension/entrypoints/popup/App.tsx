import { useCallback, useEffect, useState } from "react";
import { parseSyncCode } from "@pinboard/core/sync-code";
import {
  LAST_IMPORT_KEY,
  send,
  type ActionResult,
  type CaptureResult,
  type ExtensionStatus,
  type XImportResponse,
} from "@/src/messages";
import { getSettings, normalizeWebUrl, updateSettings } from "@/src/settings";
import { isXBookmarksUrl, X_IMPORT_DEFAULT, X_IMPORT_MAX } from "@/src/x-bookmarks";

const importSummary = (result: XImportResponse): string => {
  if (!result.ok) return result.error ?? "Could not import bookmarks.";
  const added = result.added ?? 0;
  const skipped = result.skipped ?? 0;
  const where =
    result.target === "local" ? "this device" : result.target === "legacy" ? "the sync-code pond" : "the account pond";
  const parts = [`added ${added} ${added === 1 ? "bookmark" : "bookmarks"} to ${where}`];
  if (skipped) parts.push(`${skipped} already there`);
  if (result.syncError) parts.push(`sync failed: ${result.syncError}`);
  return parts.join(" · ");
};

type TabInfo = { id?: number; title: string; url: string };

const hostOf = (url: string): string => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
};

const destinationOf = (status: ExtensionStatus | null): string => {
  if (!status) return "";
  if (status.target === "local") return "saving to this device only";
  if (status.target === "legacy") return "saving to your sync-code pond";
  if (status.account?.status === "revoked") return "saving here — account access revoked";
  if (status.account?.locked) return "saving here — account pond locked";
  return "saving to your account pond";
};

const receiptNoteOf = (result: CaptureResult): string | null => {
  if (result.syncError) return `dropped locally — sync failed: ${result.syncError}`;
  if (result.target === "local") return "saved on this device. connect an account to sync it.";
  if (result.outcome === "locked") return "saved here. unlock the account pond in settings to sync.";
  if (result.outcome === "revoked") return "saved here. this extension was disconnected; connect it again.";
  return null;
};

function App() {
  const [tab, setTab] = useState<TabInfo | null>(null);
  const [status, setStatus] = useState<ExtensionStatus | null>(null);
  const [view, setView] = useState<"save" | "settings">("save");
  const [note, setNote] = useState("");
  const [noteOpen, setNoteOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<CaptureResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const [webUrl, setWebUrl] = useState("");
  const [syncCode, setSyncCode] = useState("");
  const [connectCode, setConnectCode] = useState("");
  const [recoveryCode, setRecoveryCode] = useState("");
  const [confirmingMove, setConfirmingMove] = useState(false);
  const [confirmingDisconnect, setConfirmingDisconnect] = useState(false);
  const [importLimit, setImportLimit] = useState(String(X_IMPORT_DEFAULT));
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<XImportResponse | null>(null);

  // Pick up a running import's result if the popup stays open.
  useEffect(() => {
    if (!importing) return;
    const onChange = (changes: Record<string, { newValue?: unknown }>, area: string) => {
      if (area !== "local" || !changes[LAST_IMPORT_KEY]?.newValue) return;
      setImportResult(changes[LAST_IMPORT_KEY].newValue as XImportResponse);
      setImporting(false);
    };
    browser.storage.onChanged.addListener(onChange);
    return () => browser.storage.onChanged.removeListener(onChange);
  }, [importing]);

  const refresh = useCallback(async () => {
    setStatus(await send<ExtensionStatus>({ type: "pinboard:status" }));
  }, []);

  useEffect(() => {
    void (async () => {
      const [active] = await browser.tabs.query({ active: true, currentWindow: true });
      if (active) setTab({ id: active.id, title: active.title ?? "", url: active.url ?? "" });
      const stored = await browser.storage.local.get([LAST_IMPORT_KEY, "pinboard.importRunning"]);
      if (stored["pinboard.importRunning"]) setImporting(true);
      const last = stored[LAST_IMPORT_KEY] as XImportResponse | undefined;
      // Show an import that finished after the popup was closed.
      if (last && Date.now() - last.finishedAt < 10 * 60 * 1000) setImportResult(last);
      const settings = await getSettings();
      setWebUrl(settings.webUrl);
      setSyncCode(settings.syncCode);
      await refresh();
    })();
  }, [refresh]);

  useEffect(() => {
    if (view !== "settings") return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setView("save");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [view]);

  const save = async () => {
    setSaving(true);
    setError(null);
    setResult(null);
    try {
      const response = await send<CaptureResult>({
        type: "pinboard:capture",
        note: note.trim() || undefined,
      });
      setResult(response);
      if (!response.ok) setError(response.error ?? "Could not drop this page.");
      else setNote("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not drop this page.");
    } finally {
      setSaving(false);
    }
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
    if (await runAction("unlock", { type: "pinboard:unlock", recoveryCode })) setRecoveryCode("");
  };

  const disconnect = async () => {
    await runAction("disconnect", { type: "pinboard:disconnect" });
    setConfirmingDisconnect(false);
  };

  const moveLocal = async () => {
    await runAction("move", { type: "pinboard:move-local" });
    setConfirmingMove(false);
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
    await updateSettings({ webUrl: url, syncCode: syncCode.trim() });
    setWebUrl(url);
    setNotice("saved.");
    await refresh();
  };

  const importBookmarks = async () => {
    if (!tab?.id) return;
    const limit = Math.min(Math.max(Number.parseInt(importLimit, 10) || X_IMPORT_DEFAULT, 1), X_IMPORT_MAX);
    setImportLimit(String(limit));
    setImporting(true);
    setImportResult(null);
    await browser.storage.local.remove(LAST_IMPORT_KEY);
    try {
      const result = await send<XImportResponse>({ type: "pinboard:import-x", tabId: tab.id, limit });
      setImportResult(result);
      void refresh();
    } catch (cause) {
      setImportResult({
        ok: false,
        error: cause instanceof Error ? cause.message : "Could not import bookmarks.",
        finishedAt: Date.now(),
      });
    } finally {
      setImporting(false);
    }
  };

  const openWall = () => {
    void browser.tabs.create({ url: status?.webUrl ?? webUrl });
  };

  const openDevices = () => {
    void browser.tabs.create({ url: `${status?.webUrl ?? webUrl}/#profile` });
  };

  const toggleView = () => {
    setView((current) => (current === "save" ? "settings" : "save"));
    setError(null);
    setNotice(null);
    setConfirmingMove(false);
    setConfirmingDisconnect(false);
  };

  const domain = tab ? hostOf(tab.url) : "";
  const saved = result?.ok === true;
  const account = status?.account ?? null;

  return (
    <main className="popup">
      <header className="head">
        <span className="wordmark">
          <span className="wordmark-mark" aria-hidden="true" />
          <span>pond</span>
        </span>
        <button
          type="button"
          className="icon"
          onClick={toggleView}
          aria-label={view === "save" ? "Open settings" : "Close settings"}
          title={view === "save" ? "Settings" : "Close settings"}
        >
          {view === "save" ? (
            <span className="icon-mask icon-mask--settings" aria-hidden="true" />
          ) : (
            <span className="icon-mask icon-mask--cancel" aria-hidden="true" />
          )}
        </button>
      </header>

      {view === "settings" ? (
        <section className="view settings" aria-label="Settings">
          <h1 className="view-title">settings.</h1>

          <div className="group" aria-labelledby="account-heading">
            <h2 className="group-title" id="account-heading">account</h2>

            {account ? (
              <>
                <p className="status-line" role="status">
                  <span
                    className="status-dot"
                    data-state={account.status === "revoked" ? "error" : account.locked ? "warn" : "ok"}
                    aria-hidden="true"
                  />
                  {account.status === "revoked"
                    ? "access revoked"
                    : account.locked
                      ? "connected · locked"
                      : "connected"}
                  <span className="status-meta">{account.label}</span>
                </p>

                {account.status === "revoked" ? (
                  <p className="hint">
                    The pond no longer accepts this extension. Drops are still saved here.
                    Disconnect, then connect again with a new code.
                  </p>
                ) : null}

                {account.status === "ok" && account.locked ? (
                  <div className="field">
                    <label className="field-label" htmlFor="unlock-code">recovery code</label>
                    <input
                      id="unlock-code"
                      className="url-field"
                      value={recoveryCode}
                      onChange={(event) => setRecoveryCode(event.target.value)}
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
                      {busy === "unlock" ? "unlocking…" : "unlock"}
                    </button>
                  </div>
                ) : null}

                {status && status.localCount > 0 && account.status === "ok" ? (
                  confirmingMove ? (
                    <div className="confirm">
                      <p className="hint">
                        Move {status.localCount} local {status.localCount === 1 ? "drop" : "drops"} into
                        the account pond? They sync once the pond is unlocked.
                      </p>
                      <div className="row">
                        <button type="button" className="primary" onClick={() => void moveLocal()} disabled={busy !== null}>
                          {busy === "move" ? "moving…" : "move them"}
                        </button>
                        <button type="button" className="link" onClick={() => setConfirmingMove(false)}>
                          not now
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button type="button" className="link" onClick={() => setConfirmingMove(true)}>
                      move {status.localCount} local {status.localCount === 1 ? "drop" : "drops"} into the account pond
                    </button>
                  )
                ) : null}

                {confirmingDisconnect ? (
                  <div className="confirm">
                    <p className="hint">
                      Disconnect this extension? Its access is revoked and the pond key is
                      forgotten here. Drops already saved stay on this device.
                    </p>
                    <div className="row">
                      <button type="button" className="danger" onClick={() => void disconnect()} disabled={busy !== null}>
                        {busy === "disconnect" ? "disconnecting…" : "disconnect"}
                      </button>
                      <button type="button" className="link" onClick={() => setConfirmingDisconnect(false)}>
                        stay connected
                      </button>
                    </div>
                  </div>
                ) : (
                  <button type="button" className="link" onClick={() => setConfirmingDisconnect(true)}>
                    disconnect
                  </button>
                )}
              </>
            ) : (
              <>
                <p className="hint">
                  Drops are saved on this device until you connect. In the pond, open{" "}
                  <button type="button" className="inline-link" onClick={openDevices}>
                    profile → settings → devices
                  </button>{" "}
                  and make a connect code.
                </p>
                <div className="field">
                  <label className="field-label" htmlFor="connect-code">connect code</label>
                  <input
                    id="connect-code"
                    className="url-field"
                    value={connectCode}
                    onChange={(event) => setConnectCode(event.target.value)}
                    placeholder="from the pond, valid for 10 minutes"
                    autoComplete="off"
                    spellCheck={false}
                  />
                </div>
                <div className="field">
                  <label className="field-label" htmlFor="recovery-code">recovery code</label>
                  <input
                    id="recovery-code"
                    className="url-field"
                    value={recoveryCode}
                    onChange={(event) => setRecoveryCode(event.target.value)}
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
                  {busy === "connect" ? "connecting…" : "connect"}
                </button>
                <p className="fineprint">
                  The recovery code unlocks the pond key on this device. It is never sent anywhere.
                </p>
              </>
            )}
          </div>

          <div className="group" aria-labelledby="dashboard-heading">
            <h2 className="group-title" id="dashboard-heading">dashboard</h2>
            <div className="field">
              <label className="field-label" htmlFor="dashboard-url">dashboard url</label>
              <input
                id="dashboard-url"
                className="url-field"
                value={webUrl}
                onChange={(event) => setWebUrl(event.target.value)}
                placeholder="http://localhost:3000"
                spellCheck={false}
                disabled={Boolean(account)}
                title={account ? "Disconnect to change the dashboard URL." : undefined}
              />
            </div>

            {!account ? (
              <details className="legacy">
                <summary>use a legacy sync code</summary>
                <div className="field">
                  <label className="field-label" htmlFor="sync-code">sync code</label>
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
                  Changing or clearing the code never deletes drops already saved here.
                </p>
              </details>
            ) : null}

            {!account ? (
              <button type="button" className="primary" onClick={() => void saveConnectionSettings()}>
                save
              </button>
            ) : null}
          </div>

          <div className="actions">
            {error ? <p className="error" role="alert">{error}</p> : null}
            {notice ? <p className="notice" role="status">{notice}</p> : null}
          </div>
        </section>
      ) : saved ? (
        <section className="view success" aria-label="Saved">
          <article className="receipt">
            <h1 className="receipt-title">saved.</h1>
            <p className="receipt-domain">{domain || "this page"}</p>
            <div className="receipt-rule" />
            {result.pin?.tags.length ? (
              <div className="tags">
                {result.pin.tags.map((tag) => (
                  <span className="tag" key={tag}>{tag}</span>
                ))}
              </div>
            ) : (
              <p className="receipt-empty">no tags yet</p>
            )}
          </article>
          {receiptNoteOf(result) ? (
            <p className={result.syncError ? "sync-error" : "sync-note"} title={result.syncError}>
              {receiptNoteOf(result)}
            </p>
          ) : null}
          <div className="actions success-actions">
            <button
              type="button"
              className="link"
              onClick={() => {
                setResult(null);
                setError(null);
              }}
            >
              save another drop
            </button>
            <span className="link-sep" aria-hidden="true">/</span>
            <button type="button" className="link" onClick={openWall}>open the pond</button>
          </div>
        </section>
      ) : (
        <section className="view save" aria-label="Drop this page">
          <div className="page">
            <p className="domain">{domain || "loading"}</p>
            <h1 className="page-title">{tab ? tab.title || "Untitled page" : "Loading…"}</h1>
            <p className="page-url" title={tab?.url}>{tab?.url ?? ""}</p>
          </div>
          <div className="rule" />
          {isXBookmarksUrl(tab?.url) ? (
            <div className="import" aria-label="Import X bookmarks">
              <div className="import-row">
                <label className="field-label" htmlFor="import-limit">import the latest</label>
                <input
                  id="import-limit"
                  className="url-field import-limit"
                  inputMode="numeric"
                  value={importLimit}
                  onChange={(event) => setImportLimit(event.target.value.replace(/\D/g, "").slice(0, 4))}
                  disabled={importing}
                />
                <span className="field-label">bookmarks</span>
              </div>
              <button
                type="button"
                className="primary"
                onClick={() => void importBookmarks()}
                disabled={importing || !tab?.id}
              >
                {importing ? "scrolling your bookmarks…" : "import bookmarks"}
              </button>
              {importing ? (
                <p className="hint">Keep this tab open. You can close the popup; the import keeps going.</p>
              ) : null}
              {importResult ? (
                <p className={importResult.ok ? "notice" : "error"} role="status">
                  {importSummary(importResult)}
                </p>
              ) : null}
              <div className="rule" />
            </div>
          ) : null}
          <div className="note">
            <button
              type="button"
              className="note-toggle"
              aria-expanded={noteOpen}
              aria-controls="note-field"
              onClick={() => setNoteOpen((open) => !open)}
            >
              <span className="note-sign" aria-hidden="true">{noteOpen ? "−" : "+"}</span>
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
          <div className="actions">
            {error ? <p className="error">{error}</p> : null}
            <button type="button" className="primary" onClick={save} disabled={saving}>
              {saving ? "dropping…" : "drop this page"}
            </button>
            {status ? <p className="destination">{destinationOf(status)}</p> : null}
            <button type="button" className="link" onClick={openWall}>open the pond</button>
          </div>
        </section>
      )}
    </main>
  );
}

export default App;
