"use client";

import { Loader2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { authClient } from "@/lib/client/auth-client";
import styles from "./reset-password.module.css";

type Props = {
  token: string;
  invalidToken?: boolean;
};

const MIN_PASSWORD_LENGTH = 8;

const readAuthError = (result: unknown): string | null => {
  if (!result || typeof result !== "object" || !("error" in result)) return null;

  const error = (result as { error?: unknown }).error;
  if (!error) return null;

  if (typeof error === "string" && error.trim()) return error;

  if (typeof error === "object" && error !== null && "message" in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message.trim()) return message;
  }

  return "Could not reset your password. The link may have expired.";
};

export const ResetPasswordForm = ({ token, invalidToken = false }: Props) => {
  const hintId = useId();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);

  const missing = invalidToken || !token;

  useEffect(() => {
    if (done) headingRef.current?.focus({ preventScroll: true });
  }, [done]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    setError(null);

    if (password.length < MIN_PASSWORD_LENGTH) {
      setError(`Use at least ${MIN_PASSWORD_LENGTH} characters.`);
      return;
    }
    if (password !== confirm) {
      setError("The passwords do not match.");
      return;
    }

    setBusy(true);
    try {
      const result: unknown = await authClient.resetPassword({
        newPassword: password,
        token,
      });
      const message = readAuthError(result);
      if (message) {
        setError(message);
        return;
      }
      setPassword("");
      setConfirm("");
      setDone(true);
    } catch {
      setError("Could not reset your password. The link may have expired; request a new one.");
    } finally {
      setBusy(false);
    }
  };

  if (missing) {
    return (
      <div>
        <span className={styles.kicker}>account / password</span>
        <h1 className={styles.title}>reset link expired</h1>
        <p className={styles.copy}>
          This link is missing or no longer valid. Request a new reset email from the sign-in
          screen.
        </p>
        <Link className={`wall-button wall-button--primary ${styles.submit}`} href="/">
          back to sign in
        </Link>
      </div>
    );
  }

  if (done) {
    return (
      <div>
        <span className={styles.kicker}>account / password</span>
        <h1
          ref={headingRef}
          className={styles.title}
          tabIndex={-1}
        >
          password updated
        </h1>
        <p className={styles.copy}>
          Your account password has been changed. Sign in with the new password.
        </p>
        <p className={styles.note}>
          This changes sign-in only. It does not change or recover a pond’s encryption key.
        </p>
        <Link className={`wall-button wall-button--primary ${styles.submit}`} href="/">
          back to sign in
        </Link>
      </div>
    );
  }

  return (
    <div>
      <span className={styles.kicker}>account / password</span>
      <h1 className={styles.title}>choose a new password</h1>
      <p className={styles.copy}>Set a new password for your pond account.</p>
      <p className={styles.note}>
        This changes sign-in only. It does not change or recover a pond’s encryption key; use
        your recovery code or a passkey to unlock the pond on a new device.
      </p>

      <form className={styles.form} onSubmit={(event) => void submit(event)} noValidate>
        {error ? (
          <p className={styles.error} role="alert">
            {error}
          </p>
        ) : null}

        <div className={styles.field}>
          <label className={styles.label} htmlFor={`${hintId}-password`}>
            new password
          </label>
          <input
            id={`${hintId}-password`}
            className="wall-input"
            name="password"
            type="password"
            autoComplete="new-password"
            minLength={MIN_PASSWORD_LENGTH}
            placeholder="at least 8 characters"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            aria-describedby={hintId}
            autoFocus
            required
            disabled={busy}
          />
        </div>

        <div className={styles.field}>
          <label className={styles.label} htmlFor={`${hintId}-confirm`}>
            confirm password
          </label>
          <input
            id={`${hintId}-confirm`}
            className="wall-input"
            name="confirmPassword"
            type="password"
            autoComplete="new-password"
            placeholder="type it again"
            value={confirm}
            onChange={(event) => setConfirm(event.target.value)}
            aria-describedby={hintId}
            required
            disabled={busy}
          />
        </div>

        <p id={hintId} className={styles.hint}>
          Use at least {MIN_PASSWORD_LENGTH} characters.
        </p>

        <button
          type="submit"
          className={`wall-button wall-button--primary ${styles.submit}`}
          disabled={busy}
        >
          {busy ? <Loader2 size={13} className="spin" aria-hidden="true" /> : null}
          {busy ? "updating…" : "update password"}
        </button>
      </form>

      <Link className={styles.back} href="/">
        back to sign in
      </Link>
    </div>
  );
};
