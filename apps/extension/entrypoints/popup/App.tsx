import { useEffect, useState } from "react";
import { parseSyncCode } from "@pinboard/core/sync-code";
import { DEFAULT_SETTINGS, getSettings, saveSettings, type ExtensionSettings } from "@/src/settings";

type TabInfo = { title: string; url: string };

type CaptureResponse = {
  ok: boolean;
  pin?: { title: string; tags: string[] };
  error?: string;
  syncError?: string;
};

const hostOf = (url: string): string => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
};

function App() {
  const [tab, setTab] = useState<TabInfo | null>(null);
  const [settings, setSettings] = useState<ExtensionSettings>(DEFAULT_SETTINGS);
  const [view, setView] = useState<"save" | "settings">("save");
  const [note, setNote] = useState("");
  const [noteOpen, setNoteOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<CaptureResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [savedSettings, setSavedSettings] = useState(false);

  useEffect(() => {
    void (async () => {
      const [active] = await browser.tabs.query({ active: true, currentWindow: true });
      if (active) setTab({ title: active.title ?? "", url: active.url ?? "" });
      setSettings(await getSettings());
    })();
  }, []);

  useEffect(() => {
    if (view !== "settings") return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setView("save");
        setError(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [view]);

  const save = async () => {
    setSaving(true);
    setError(null);
    setResult(null);
    try {
      const response = (await browser.runtime.sendMessage({
        type: "pinboard:capture",
        note: note.trim() || undefined,
      })) as CaptureResponse;
      setResult(response);
      if (!response.ok) setError(response.error ?? "Could not drop this page.");
      else setNote("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not drop this page.");
    } finally {
      setSaving(false);
    }
  };

  const updateSettings = async () => {
    setError(null);
    if (settings.syncCode.trim()) {
      try {
        parseSyncCode(settings.syncCode);
      } catch {
        setError("That sync code looks malformed.");
        return;
      }
    }
    await saveSettings(settings);
    setSavedSettings(true);
    window.setTimeout(() => setSavedSettings(false), 1600);
  };

  const openWall = () => {
    void browser.tabs.create({ url: settings.webUrl });
  };

  const toggleView = () => {
    setView((current) => (current === "save" ? "settings" : "save"));
    setError(null);
    setSavedSettings(false);
  };

  const domain = tab ? hostOf(tab.url) : "";
  const saved = result?.ok === true;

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
          {view === "save" ? <span className="icon-mask icon-mask--settings" aria-hidden="true" /> : <span className="icon-mask icon-mask--cancel" aria-hidden="true" />}
        </button>
      </header>

      {view === "settings" ? (
        <section className="view settings" aria-label="Settings">
          <h1 className="view-title">settings.</h1>

          <div className="field">
            <label className="field-label" htmlFor="sync-code">sync code</label>
            <textarea
              id="sync-code"
              className="sync-field"
              rows={3}
              value={settings.syncCode}
              onChange={(event) => setSettings({ ...settings, syncCode: event.target.value })}
              placeholder="pinboard://..."
              spellCheck={false}
            />
          </div>

          <div className="field">
            <label className="field-label" htmlFor="dashboard-url">dashboard url</label>
            <input
              id="dashboard-url"
              className="url-field"
              value={settings.webUrl}
              onChange={(event) => setSettings({ ...settings, webUrl: event.target.value })}
              placeholder="http://localhost:3000"
              spellCheck={false}
            />
          </div>

          <div className="actions">
            {error ? <p className="error">{error}</p> : null}
            <button type="button" className="primary" onClick={updateSettings}>
              {savedSettings ? "saved" : "save"}
            </button>
            <p className="fineprint">
              Your sync code never leaves this device. The server only sees ciphertext.
            </p>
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

          {result.syncError ? (
            <p className="sync-error" title={result.syncError}>
              dropped locally — sync failed: {result.syncError}
            </p>
          ) : null}

          <div className="actions success-actions">
            <button type="button" className="link" onClick={() => {
              setResult(null);
              setError(null);
            }}>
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
            <button type="button" className="link" onClick={openWall}>open the pond</button>
          </div>
        </section>
      )}
    </main>
  );
}

export default App;
