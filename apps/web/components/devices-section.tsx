"use client";

import { encodePairCode } from "@pinboard/core";
import { Loader2, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ApiError,
  issueConnectCode,
  listDeviceTokens,
  revokeDeviceToken,
  type ApiDeviceToken,
  type IssuedConnectCode,
} from "@/lib/client/api";
import { pairInstalledExtension } from "@/lib/client/extension-bridge";
import { relativeTime } from "@/lib/client/format";
import { qrSvg } from "@/lib/client/qr";
import { AnimatedIcon } from "./animated-icon";
import styles from "./profile-settings.module.css";

type DevicesSectionProps = {
  index: string;
  headingId: string;
  embedded?: boolean;
  /** Base64url pond DEK held only in page memory; never persisted or sent to the server. */
  unlockedDek?: string | null;
  extensionInstalled?: boolean | null;
};

const errorText = (cause: unknown, fallback: string): string => {
  if (cause instanceof ApiError) {
    if (cause.status === 401) return "Sign in again to manage devices.";
    if (cause.status === 429) return "Too many requests. Wait a minute and try again.";
    if (cause.status === 409) return cause.message;
  }
  return fallback;
};

const deviceState = (device: ApiDeviceToken, now: number): "active" | "revoked" | "expired" => {
  if (device.revokedAt) return "revoked";
  if (device.expiresAt && device.expiresAt <= now) return "expired";
  return "active";
};

/**
 * Account pond devices: pair this browser's extension in one click, create a
 * one-paste `pond-pair://` code (and QR) for another browser, or fall back to
 * a connect code plus recovery code. Only token metadata reaches the browser;
 * raw tokens are shown to the device that redeems a code and nowhere else.
 */
export const DevicesSection = ({
  index,
  headingId,
  embedded = false,
  unlockedDek = null,
  extensionInstalled = null,
}: DevicesSectionProps) => {
  const [devices, setDevices] = useState<ApiDeviceToken[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [connect, setConnect] = useState<IssuedConnectCode | null>(null);
  const [pairCode, setPairCode] = useState<string | null>(null);
  const [pairStatus, setPairStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [copiedPair, setCopiedPair] = useState(false);
  const [confirmRevoke, setConfirmRevoke] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const load = useCallback(async () => {
    try {
      setDevices(await listDeviceTokens());
      setLoadError(null);
    } catch (cause) {
      setLoadError(errorText(cause, "Couldn't load your devices."));
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    listDeviceTokens()
      .then((next) => {
        if (cancelled) return;
        setDevices(next);
        setLoadError(null);
      })
      .catch((cause: unknown) => {
        if (!cancelled) setLoadError(errorText(cause, "Couldn't load your devices."));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Expire the visible code on time, and refresh the list so a newly
  // connected extension appears without a reload.
  useEffect(() => {
    if (!connect) return;
    const timer = window.setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (connect.expiresAt <= current) {
        setConnect(null);
        setPairCode(null);
      }
    }, 5_000);
    const poll = window.setInterval(() => void load(), 10_000);
    return () => {
      window.clearInterval(timer);
      window.clearInterval(poll);
    };
  }, [connect, load]);

  const makeCode = async () => {
    setBusy("code");
    setError(null);
    setCopied(false);
    setPairStatus(null);
    try {
      setConnect(await issueConnectCode());
      setPairCode(null);
      setNow(Date.now());
    } catch (cause) {
      setError(errorText(cause, "Couldn't create a connect code."));
    } finally {
      setBusy(null);
    }
  };

  const makePairCode = async () => {
    if (!unlockedDek) {
      await makeCode();
      return;
    }
    setBusy("paircode");
    setError(null);
    setCopied(false);
    setCopiedPair(false);
    setPairStatus(null);
    try {
      const issued = await issueConnectCode();
      const next = encodePairCode({
        webUrl: window.location.origin,
        connectCode: issued.code,
        dek: unlockedDek,
      });
      setConnect(issued);
      setPairCode(next);
      setNow(Date.now());
    } catch (cause) {
      setError(errorText(cause, "Couldn't create a pair code."));
    } finally {
      setBusy(null);
    }
  };

  const pairThisBrowser = async () => {
    if (!unlockedDek || busy !== null) return;
    setBusy("pair");
    setError(null);
    setPairStatus(null);
    try {
      const issued = await issueConnectCode();
      const result = await pairInstalledExtension({
        code: issued.code,
        dek: unlockedDek,
        webUrl: window.location.origin,
      });
      if (!result.ok) {
        setError(result.error ?? "Couldn't pair this browser's extension.");
        return;
      }
      setPairStatus(`Connected ${result.label ?? "this browser"} — syncing now.`);
      await load();
    } catch (cause) {
      setError(errorText(cause, "Couldn't pair this browser's extension."));
    } finally {
      setBusy(null);
    }
  };

  const copyCode = async () => {
    if (!connect) return;
    try {
      await navigator.clipboard.writeText(connect.code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    } catch {
      setCopied(false);
    }
  };

  const copyPair = async () => {
    if (!pairCode) return;
    try {
      await navigator.clipboard.writeText(pairCode);
      setCopiedPair(true);
      window.setTimeout(() => setCopiedPair(false), 1400);
    } catch {
      setCopiedPair(false);
    }
  };

  const revoke = async (id: string) => {
    setBusy(id);
    setError(null);
    try {
      await revokeDeviceToken(id);
      setConfirmRevoke(null);
      await load();
    } catch (cause) {
      setError(errorText(cause, "Couldn't remove that device."));
    } finally {
      setBusy(null);
    }
  };

  const minutesLeft = connect ? Math.max(1, Math.ceil((connect.expiresAt - now) / 60_000)) : 0;
  const visible = (devices ?? []).filter((device) => deviceState(device, now) === "active");
  const inactive = (devices ?? []).length - visible.length;
  const canQuickPair = extensionInstalled === true && Boolean(unlockedDek);
  const pairQr = useMemo(
    () =>
      pairCode
        ? qrSvg(pairCode, {
            margin: 4,
            label: "Scan to connect another browser to this pond",
          })
        : null,
    [pairCode],
  );

  const body = (
    <>
      <p className={styles.note}>
        {unlockedDek
          ? "Pair the extension in this browser in one click, or send a single pair code to another browser."
          : "Create a connect code, then paste it into the extension's settings along with your recovery code. The recovery code stays in the extension and is never sent anywhere."}
      </p>

      {pairStatus ? (
        <p className={styles.successNote} role="status">
          {pairStatus}
        </p>
      ) : null}

      {canQuickPair ? (
        <div className={styles.actions}>
          <button
            type="button"
            className={`wall-button wall-button--primary ${styles.pairButton}`}
            onClick={() => void pairThisBrowser()}
            disabled={busy !== null}
          >
            {busy === "pair" ? (
              <Loader2 size={15} className="spin" />
            ) : (
              <AnimatedIcon name="link" size={18} />
            )}
            {busy === "pair" ? "pairing…" : "pair this browser's extension"}
          </button>
        </div>
      ) : null}

      {pairCode && pairQr ? (
        <>
          <div className={styles.pairBox}>
            <div className={styles.pairCopy}>
              <span className={styles.fieldLabel}>quick-pair code</span>
              <div className={styles.codeSlip}>
                <code className={`${styles.code} ${styles.pairCode}`}>{pairCode}</code>
                <button
                  type="button"
                  className={`wall-button ${styles.copyButton}`}
                  onClick={() => void copyPair()}
                  aria-label={copiedPair ? "Pair code copied" : "Copy pair code"}
                >
                  {copiedPair ? (
                    <AnimatedIcon name="check" size={18} play="once" />
                  ) : (
                    <AnimatedIcon name="copy" size={18} />
                  )}
                  {copiedPair ? "copied" : "copy"}
                </button>
              </div>
              <p className={styles.note}>
                Includes your pond key directly — expires in ~10 minutes, never sent to the
                server.
              </p>
              <p className={styles.note} role="status">
                Works once, for about {minutesLeft} {minutesLeft === 1 ? "minute" : "minutes"}.
              </p>
            </div>
            <div
              className={styles.qrBox}
              dangerouslySetInnerHTML={{ __html: pairQr }}
            />
          </div>

          {connect ? (
            <details className={styles.manualFallback}>
              <summary>use connect code + recovery code separately</summary>
              <div className={styles.codeSlip}>
                <code className={styles.code}>{connect.code}</code>
                <button
                  type="button"
                  className={`wall-button ${styles.copyButton}`}
                  onClick={() => void copyCode()}
                  aria-label={copied ? "Connect code copied" : "Copy connect code"}
                >
                  {copied ? (
                    <AnimatedIcon name="check" size={18} play="once" />
                  ) : (
                    <AnimatedIcon name="copy" size={18} />
                  )}
                  {copied ? "copied" : "copy"}
                </button>
              </div>
              <p className={styles.note}>
                Paste this connect code into the extension&apos;s settings along with your recovery
                code. Use this if the other browser can&apos;t open a pair code or the pond is
                locked.
              </p>
            </details>
          ) : null}
        </>
      ) : connect ? (
        <>
          <div className={styles.codeSlip}>
            <code className={styles.code}>{connect.code}</code>
            <button
              type="button"
              className={`wall-button ${styles.copyButton}`}
              onClick={() => void copyCode()}
              aria-label={copied ? "Connect code copied" : "Copy connect code"}
            >
              {copied ? (
                <AnimatedIcon name="check" size={18} play="once" />
              ) : (
                <AnimatedIcon name="copy" size={18} />
              )}
              {copied ? "copied" : "copy"}
            </button>
          </div>
          <p className={styles.note} role="status">
            Works once, for about {minutesLeft} {minutesLeft === 1 ? "minute" : "minutes"}.
          </p>
        </>
      ) : null}

      <div className={styles.actions}>
        {unlockedDek ? (
          <button
            type="button"
            className={canQuickPair ? "wall-button" : "wall-button wall-button--primary"}
            onClick={() => void makePairCode()}
            disabled={busy !== null}
          >
            {busy === "paircode" ? (
              <Loader2 size={15} className="spin" />
            ) : (
              <AnimatedIcon name="link" size={18} />
            )}
            {busy === "paircode"
              ? "creating…"
              : pairCode
                ? "new pair code"
                : "connect another browser"}
          </button>
        ) : (
          <button
            type="button"
            className="wall-button"
            onClick={() => void makeCode()}
            disabled={busy !== null}
          >
            {busy === "code" ? (
              <Loader2 size={15} className="spin" />
            ) : (
              <AnimatedIcon name="link" size={18} />
            )}
            {connect ? "new code" : "connect the extension"}
          </button>
        )}
      </div>

      {!unlockedDek ? (
        <p className={styles.note}>
          Unlock this pond to pair this browser&apos;s extension in one click or create a
          single-paste pair code.
        </p>
      ) : null}

      {error ? (
        <p className={styles.errorNote} role="alert">
          {error}
        </p>
      ) : null}

      {loadError ? (
        <p className={styles.errorNote} role="alert">
          {loadError}{" "}
          <button type="button" className={styles.inlineButton} onClick={() => void load()}>
            retry
          </button>
        </p>
      ) : devices === null ? (
        <p className={styles.note}>loading devices…</p>
      ) : visible.length ? (
        <ul className={styles.deviceList}>
          {visible.map((device) => (
            <li key={device.id} className={styles.device}>
              <span className={styles.deviceText}>
                <span className={styles.deviceLabel}>{device.label}</span>
                <span className={styles.deviceMeta}>
                  connected {relativeTime(device.createdAt)}
                  {device.lastSeenAt ? ` · last seen ${relativeTime(device.lastSeenAt)}` : " · not seen yet"}
                </span>
              </span>
              {confirmRevoke === device.id ? (
                <span className={styles.deviceConfirm}>
                  <button
                    type="button"
                    className={styles.dangerButton}
                    onClick={() => void revoke(device.id)}
                    disabled={busy !== null}
                  >
                    {busy === device.id ? <Loader2 size={13} className="spin" /> : null}
                    remove
                  </button>
                  <button
                    type="button"
                    className={styles.inlineButton}
                    onClick={() => setConfirmRevoke(null)}
                    disabled={busy !== null}
                  >
                    keep
                  </button>
                </span>
              ) : (
                <button
                  type="button"
                  className={styles.inlineButton}
                  onClick={() => setConfirmRevoke(device.id)}
                  aria-label={`Remove ${device.label}`}
                >
                  <X size={13} strokeWidth={1.6} aria-hidden="true" />
                  remove
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className={styles.note}>No browsers connected yet.</p>
      )}

      {inactive > 0 ? (
        <p className={styles.note}>
          {inactive} removed or expired {inactive === 1 ? "device is" : "devices are"} hidden.
        </p>
      ) : null}
    </>
  );

  if (embedded) return body;

  return (
    <section className={styles.section} aria-labelledby={headingId}>
      <header className={styles.sectionHead}>
        <span className={styles.index} aria-hidden="true">
          {index}
        </span>
        <h2 className={styles.title} id={headingId}>
          devices
        </h2>
      </header>

      {body}
    </section>
  );
};
