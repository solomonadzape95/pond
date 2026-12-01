"use client";

import { Loader2 } from "lucide-react";
import { Clickon } from "./icon";
import { useState } from "react";
import { Wordmark } from "./wordmark";

type Props = {
  onCreate: () => Promise<void>;
  onJoin: (code: string) => Promise<void>;
};

export const SetupView = ({ onCreate, onJoin }: Props) => {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState<"create" | "join" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const create = async () => {
    setBusy("create");
    setError(null);
    try {
      await onCreate();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not create the pond.");
    } finally {
      setBusy(null);
    }
  };

  const join = async () => {
    if (!code.trim()) return;
    setBusy("join");
    setError(null);
    try {
      await onJoin(code.trim());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not join that pond.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <main className="setup wall-grid-bg">
      <section className="setup-left">
        <Wordmark />
        <h1>
          keep what
          <br />
          you find.
        </h1>
        <p className="setup-copy">
          A quiet pond for the drops you want to keep. Save once, tag automatically, and find it again by
          meaning.
        </p>
        <p className="setup-meta wall-mono">local-first · encrypted before sync · no filing</p>
      </section>

      <section className="setup-panel">
        <h2>start a pond</h2>
        <p className="setup-panel-copy">
          Create a pond on this device. Paste the sync code on another browser and it follows you.
        </p>
        <button type="button" className="wall-button wall-button--primary setup-submit" onClick={create} disabled={busy !== null}>
          {busy === "create" ? <Loader2 size={15} className="spin" /> : null}
          create a pond
        </button>

        <p className="setup-or wall-mono">or</p>

        <textarea
          className="wall-textarea setup-code"
          rows={3}
          value={code}
          onChange={(event) => setCode(event.target.value)}
          placeholder="pinboard://..."
          aria-label="Sync code"
        />
        <button type="button" className="wall-button setup-submit" onClick={join} disabled={busy !== null || !code.trim()}>
          {busy === "join" ? <Loader2 size={15} className="spin" /> : <Clickon name="link" size={13} />}
          join a pond
        </button>

        {error ? <p className="setup-error">{error}</p> : null}
        <p className="setup-fineprint">The sync code is the only key. We cannot recover it for you.</p>
      </section>
    </main>
  );
};
