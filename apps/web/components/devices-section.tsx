"use client";

import { Loader2, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import {
  ApiError,
  issueConnectCode,
  listDeviceTokens,
  revokeDeviceToken,
  type ApiDeviceToken,
  type IssuedConnectCode,
} from "@/lib/client/api";
import { relativeTime } from "@/lib/client/format";
import { AnimatedIcon } from "./animated-icon";
import styles from "./profile-settings.module.css";

type DevicesSectionProps = {
  index: string;
  headingId: string;
  embedded?: boolean;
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
 * Account pond devices: issue a one-time extension connect code, and list or
 * revoke device tokens. Only token metadata reaches the browser; raw tokens
 * are shown to the device that redeems a code and nowhere else.
 */
export const DevicesSection = ({ index, headingId, embedded = false }: DevicesSectionProps) => {
  const [devices, setDevices] = useState<ApiDeviceToken[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [connect, setConnect] = useState<IssuedConnectCode | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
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

  // Expire the visible connect code on time, and refresh the list so a newly
  // connected extension appears without a reload.
  useEffect(() => {
    if (!connect) return;
    const timer = window.setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (connect.expiresAt <= current) setConnect(null);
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
    try {
      setConnect(await issueConnectCode());
      setNow(Date.now());
    } catch (cause) {
      setError(errorText(cause, "Couldn't create a connect code."));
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

  const body = (
    <>
      <p className={styles.note}>
        Create a connect code, then paste it into the extension&apos;s settings along with your recovery
        code. The recovery code stays in the extension and is never sent anywhere.
      </p>

      {connect ? (
        <>
          <div className={styles.codeSlip}>
            <code className={styles.code}>{connect.code}</code>
            <button
              type="button"
              className={`wall-button ${styles.copyButton}`}
              onClick={() => void copyCode()}
              aria-label={copied ? "Connect code copied" : "Copy connect code"}
            >
              {copied ? <AnimatedIcon name="check" size={18} play="once" /> : <AnimatedIcon name="copy" size={18} />}
              {copied ? "copied" : "copy"}
            </button>
          </div>
          <p className={styles.note} role="status">
            Works once, for about {minutesLeft} {minutesLeft === 1 ? "minute" : "minutes"}.
          </p>
        </>
      ) : null}

      <div className={styles.actions}>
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
      </div>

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
