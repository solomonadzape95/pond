"use client";

import { ArrowLeft, Eye, EyeOff, Loader2 } from "lucide-react";
import Link from "next/link";
import type { FormEvent } from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import { BrandMark } from "./brand-mark";
import { GetExtension } from "./get-extension";
import { HeroField } from "./hero-field";
import { LandingExplainer } from "./landing-explainer";
import { DEFAULT_APP_NAME } from "@/lib/app-name";
import { useDocumentTitle } from "@/lib/client/app-name";
import { authClient } from "@/lib/client/auth-client";

type AuthProvider = "google" | "github";

export type AvailableAuthProviders = {
  google: boolean;
  github: boolean;
  emailDelivery: boolean;
};

const DEFAULT_AVAILABLE_PROVIDERS: AvailableAuthProviders = {
  google: true,
  github: true,
  emailDelivery: true,
};

// The account shell is the target login screen. The handlers stay unwired
// until the backend auth work lands; the UI is kept for that flow.
const ACCOUNTS_ENABLED = true;

type Props = {
  mode?: "live" | "preview";
  onCreate?: () => Promise<void>;
  onJoin?: (code: string) => void | Promise<void>;
  onProviderAuth?: (provider: AuthProvider) => void | Promise<void>;
  onEmailAuth?: (email: string, password: string) => void | Promise<void>;
  onEmailSignUp?: (email: string, password: string) => void | Promise<void>;
  onForgotPassword?: (email: string) => void | Promise<void>;
  availableProviders?: AvailableAuthProviders;
  showLocalNote?: boolean;
  initialAuthOpen?: boolean;
};

type Busy = "create" | "sync" | "email" | "forgot" | "resend" | AuthProvider | null;

type EmailMode = "signin" | "signup";

type Message = {
  kind: "notice" | "error";
  text: string;
};

const errorMessage = (cause: unknown, fallback: string): string =>
  cause instanceof Error && cause.message.trim() ? cause.message.trim() : fallback;

const isUnverifiedEmailError = (message: string): boolean =>
  /verif|unverified|confirm your email/i.test(message);

const authResultError = (result: unknown, fallback: string): string | null => {
  if (!result || typeof result !== "object" || !("error" in result)) return null;
  const error = (result as { error?: unknown }).error;
  if (!error) return null;
  if (typeof error === "string" && error.trim()) return error.trim();
  if (typeof error === "object" && "message" in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message.trim()) return message.trim();
  }
  return fallback;
};

const GoogleIcon = () => (
  <svg
    viewBox="0 0 24 24"
    width={14}
    height={14}
    fill="currentColor"
    aria-hidden="true"
    focusable="false"
  >
    <path d="M12 11v2.9h5.2c-.22 1.3-1.6 3.9-5.2 3.9-3.13 0-5.68-2.59-5.68-5.8S8.87 6.2 12 6.2c1.78 0 2.97.76 3.65 1.42l2.49-2.4C16.6 3.72 14.55 3 12 3 6.92 3 3 6.92 3 12s3.92 9 9 9c5.19 0 8.62-3.65 8.62-8.79 0-.59-.06-1.04-.14-1.49H12Z" />
  </svg>
);

const GitHubIcon = () => (
  <svg
    viewBox="0 0 16 16"
    width={14}
    height={14}
    fill="currentColor"
    aria-hidden="true"
    focusable="false"
  >
    <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
  </svg>
);

export const LandingView = ({
  mode = "live",
  onCreate,
  onJoin,
  onProviderAuth,
  onEmailAuth,
  onEmailSignUp,
  onForgotPassword,
  availableProviders = DEFAULT_AVAILABLE_PROVIDERS,
  initialAuthOpen = false,
}: Props) => {
  const preview = mode === "preview";
  const appName = DEFAULT_APP_NAME;
  const [authOpen, setAuthOpen] = useState(initialAuthOpen);
  const [syncOpen, setSyncOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [emailMode, setEmailMode] = useState<EmailMode>("signin");
  const [pendingVerificationEmail, setPendingVerificationEmail] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState<Busy>(null);
  const [message, setMessage] = useState<Message | null>(null);
  const oauthCount = Number(availableProviders.google) + Number(availableProviders.github);
  const emailRef = useRef<HTMLInputElement>(null);
  const codeRef = useRef<HTMLTextAreaElement>(null);
  const ctaRef = useRef<HTMLButtonElement>(null);
  const startRef = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);

  useDocumentTitle(preview ? "design preview" : "keep what matters");

  const backToLanding = useCallback(() => {
    setAuthOpen(false);
    setSyncOpen(false);
    setCode("");
    setPassword("");
    setShowPassword(false);
    setEmailMode("signin");
    setPendingVerificationEmail(null);
    setMessage(null);
    returnFocus.current = true;
  }, []);

  const openAuth = () => {
    setMessage(null);
    setAuthOpen(true);
  };

  const openSync = () => {
    setMessage(null);
    setSyncOpen(true);
  };

  const closeSync = () => {
    setMessage(null);
    setSyncOpen(false);
  };

  const createPond = async () => {
    if (busy !== null) return;
    if (!onCreate) {
      setMessage({
        kind: "notice",
        text: preview
          ? "Creating a pond isn’t available in preview."
          : "Creating a pond isn’t connected yet.",
      });
      return;
    }

    setBusy("create");
    setMessage(null);
    try {
      await onCreate();
    } catch {
      setMessage({ kind: "error", text: "Could not create the pond." });
    } finally {
      setBusy(null);
    }
  };

  const providerAuth = async (provider: AuthProvider) => {
    if (busy !== null) return;
    setMessage(null);

    if (!onProviderAuth) {
      setMessage({
        kind: "notice",
        text:
          provider === "google"
            ? "Google sign-in isn’t connected yet."
            : "GitHub sign-in isn’t connected yet.",
      });
      return;
    }

    setBusy(provider);
    try {
      await onProviderAuth(provider);
    } catch (cause) {
      setMessage({
        kind: "error",
        text: errorMessage(
          cause,
          provider === "google" ? "Could not sign in with Google." : "Could not sign in with GitHub.",
        ),
      });
    } finally {
      setBusy(null);
    }
  };

  const changeEmailMode = (next: EmailMode) => {
    setEmailMode(next);
    setPendingVerificationEmail(null);
    setMessage(null);
  };

  const submitEmail = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy !== null) return;
    setMessage(null);

    const signUp = emailMode === "signup";
    const handler = signUp ? onEmailSignUp : onEmailAuth;

    if (!handler) {
      setMessage({
        kind: "notice",
        text: signUp ? "Email sign-up isn’t connected yet." : "Email sign-in isn’t connected yet.",
      });
      return;
    }

    const trimmed = email.trim();
    if (!trimmed || !password) {
      setMessage({ kind: "error", text: "Enter your email and password." });
      return;
    }
    if (signUp && password.length < 8) {
      setMessage({ kind: "error", text: "Use at least 8 characters for your password." });
      return;
    }

    setPendingVerificationEmail(null);
    setBusy("email");
    try {
      await handler(trimmed, password);
    } catch (cause) {
      const text = errorMessage(
        cause,
        signUp ? "Could not create the account." : "Could not sign in.",
      );
      if (!signUp && availableProviders.emailDelivery && isUnverifiedEmailError(text)) {
        setPendingVerificationEmail(trimmed);
      }
      setMessage({ kind: "error", text });
    } finally {
      setBusy(null);
    }
  };

  const resendVerification = async () => {
    if (!pendingVerificationEmail || busy !== null) return;
    setBusy("resend");
    setMessage(null);
    try {
      const result = await authClient.sendVerificationEmail({
        email: pendingVerificationEmail,
        callbackURL: "/",
      });
      const error = authResultError(result, "Could not send the verification email.");
      if (error) throw new Error(error);
      setMessage({
        kind: "notice",
        text: "Verification email sent. Check your inbox, then sign in.",
      });
    } catch (cause) {
      setMessage({
        kind: "error",
        text: errorMessage(cause, "Could not send the verification email."),
      });
    } finally {
      setBusy(null);
    }
  };

  const forgotPassword = async () => {
    if (busy !== null) return;
    setMessage(null);

    if (!onForgotPassword) {
      setMessage({ kind: "notice", text: "Password reset isn’t connected yet." });
      return;
    }

    const trimmed = email.trim();
    if (!trimmed) {
      setMessage({ kind: "error", text: "Enter your email first, then try again." });
      emailRef.current?.focus();
      return;
    }

    setBusy("forgot");
    try {
      await onForgotPassword(trimmed);
    } catch {
      setMessage({ kind: "error", text: "Could not start a password reset." });
    } finally {
      setBusy(null);
    }
  };

  const syncSignIn = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy !== null || !code.trim()) return;
    setMessage(null);

    if (!onJoin) {
      setMessage({ kind: "notice", text: "Sync-code sign-in isn’t connected yet." });
      return;
    }

    setBusy("sync");
    try {
      await onJoin(code.trim());
    } catch {
      setMessage({ kind: "error", text: "Could not join the pond." });
    } finally {
      setBusy(null);
    }
  };

  useEffect(() => {
    if (!authOpen) return;
    if (syncOpen) {
      codeRef.current?.focus({ preventScroll: true });
      return;
    }
    if (ACCOUNTS_ENABLED) {
      emailRef.current?.focus({ preventScroll: true });
      return;
    }
    startRef.current?.focus({ preventScroll: true });
  }, [authOpen, syncOpen]);

  useEffect(() => {
    if (authOpen || !returnFocus.current) return;
    returnFocus.current = false;
    ctaRef.current?.focus({ preventScroll: true });
  }, [authOpen]);

  useEffect(() => {
    if (!authOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      if (syncOpen) {
        setMessage(null);
        setSyncOpen(false);
        return;
      }
      backToLanding();
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [authOpen, syncOpen, backToLanding]);

  return (
    <main className="landing" data-auth={authOpen ? "true" : "false"}>
      <HeroField />
      <Link href="/docs" className="landing-docs-link">
        docs
      </Link>
      <h1 className="sr-only">{appName}</h1>

      <section className="landing-hero" aria-label="Welcome">
        <div className="landing-brand">
          <BrandMark className="landing-logo" />

          <div className="landing-name-row">
            <span className="app-name-field app-name-field--hero app-name-field--readonly">
              <span className="app-name-field__text">{DEFAULT_APP_NAME}</span>
            </span>
          </div>
        </div>

        <div
          className="landing-aside"
          inert={authOpen ? true : undefined}
          aria-hidden={authOpen ? true : undefined}
        >
          <p className="landing-sub">
            A quiet place for the links you want to keep. Save once, and find them again by meaning.
          </p>

          <div className="landing-actions">
            <button
              ref={ctaRef}
              type="button"
              className="wall-button wall-button--primary landing-cta"
              onClick={openAuth}
              disabled={busy !== null}
              aria-expanded={authOpen}
              aria-controls="landing-auth"
            >
              dive in
            </button>
            <GetExtension />
          </div>
        </div>

        <div
          className="landing-auth-slot"
          inert={!authOpen ? true : undefined}
          aria-hidden={!authOpen ? true : undefined}
        >
          <div className="landing-auth-clip">
            <section
              id="landing-auth"
              className="landing-auth"
              aria-labelledby="landing-auth-title"
            >
              <div className="landing-auth__bar">
                <button
                  type="button"
                  className="landing-auth__back"
                  onClick={syncOpen ? closeSync : backToLanding}
                >
                  <ArrowLeft size={12} strokeWidth={1.75} aria-hidden="true" />
                  back
                </button>

                {ACCOUNTS_ENABLED && !syncOpen ? (
                  <div className="landing-auth__mode" role="group" aria-label="Email access">
                    <button
                      type="button"
                      className="landing-auth__mode-option"
                      aria-pressed={emailMode === "signin"}
                      onClick={() => changeEmailMode("signin")}
                      disabled={busy !== null}
                    >
                      sign in
                    </button>
                    <button
                      type="button"
                      className="landing-auth__mode-option"
                      aria-pressed={emailMode === "signup"}
                      onClick={() => changeEmailMode("signup")}
                      disabled={busy !== null}
                    >
                      sign up
                    </button>
                  </div>
                ) : null}
              </div>

              {ACCOUNTS_ENABLED ? (
                <h2 id="landing-auth-title" className="sr-only">
                  {syncOpen
                    ? `Open ${appName} with a sync code`
                    : emailMode === "signup"
                      ? `Create an account for ${appName}`
                      : `Sign in to ${appName}`}
                </h2>
              ) : (
                <div className="landing-auth__intro">
                  <h2 id="landing-auth-title">Open your pond</h2>
                </div>
              )}

              {syncOpen ? (
                <form
                  className="landing-auth__sync"
                  onSubmit={(event) => void syncSignIn(event)}
                >
                  <label className="landing-auth__label" htmlFor="landing-sync-code">
                    sync code
                  </label>
                  <textarea
                    ref={codeRef}
                    id="landing-sync-code"
                    className="landing-auth__code"
                    rows={2}
                    value={code}
                    onChange={(event) => setCode(event.target.value)}
                    placeholder="pinboard://…"
                    spellCheck={false}
                    autoComplete="off"
                    autoCapitalize="off"
                  />
                  <div className="landing-auth__sync-actions">
                    <button
                      type="submit"
                      className="wall-button wall-button--primary landing-auth__sync-submit"
                      disabled={busy !== null || !code.trim()}
                    >
                      {busy === "sync" ? <Loader2 size={14} className="spin" /> : null}
                      {busy === "sync" ? "importing…" : "open pond"}
                    </button>
                    <button
                      type="button"
                      className="landing-auth__cancel"
                      onClick={closeSync}
                      disabled={busy !== null}
                    >
                      cancel
                    </button>
                  </div>
                </form>
              ) : ACCOUNTS_ENABLED ? (
                <>
                  {oauthCount > 0 ? (
                    <>
                      <div
                        className={`landing-auth__providers ${
                          oauthCount === 1 ? "landing-auth__providers--single" : ""
                        }`}
                      >
                        {availableProviders.google ? (
                          <button
                            type="button"
                            className="wall-button landing-auth__provider"
                            onClick={() => void providerAuth("google")}
                            disabled={busy !== null}
                          >
                            {busy === "google" ? (
                              <Loader2 size={13} className="spin" />
                            ) : (
                              <GoogleIcon />
                            )}
                            {busy === "google" ? "opening…" : "google"}
                          </button>
                        ) : null}

                        {availableProviders.github ? (
                          <button
                            type="button"
                            className="wall-button landing-auth__provider"
                            onClick={() => void providerAuth("github")}
                            disabled={busy !== null}
                          >
                            {busy === "github" ? (
                              <Loader2 size={13} className="spin" />
                            ) : (
                              <GitHubIcon />
                            )}
                            {busy === "github" ? "opening…" : "github"}
                          </button>
                        ) : null}
                      </div>

                      <div className="landing-auth__or" role="separator" aria-label="or">
                        <span>or</span>
                      </div>
                    </>
                  ) : null}

                  <form
                    className="landing-auth__form"
                    onSubmit={(event) => void submitEmail(event)}
                    noValidate
                  >
                    <div className="landing-auth__field">
                      <label className="landing-auth__label" htmlFor="landing-auth-email">
                        email
                      </label>
                      <input
                        ref={emailRef}
                        id="landing-auth-email"
                        className="landing-auth__input"
                        name="email"
                        type="email"
                        autoComplete="email"
                        inputMode="email"
                        placeholder="you@example.com"
                        value={email}
                        onChange={(event) => setEmail(event.target.value)}
                        autoCapitalize="off"
                        spellCheck={false}
                      />
                    </div>

                    <div className="landing-auth__field">
                      <div className="landing-auth__label-row">
                        <label className="landing-auth__label" htmlFor="landing-auth-password">
                          password
                        </label>
                        {emailMode === "signin" && availableProviders.emailDelivery ? (
                          <button
                            type="button"
                            className="landing-auth__forgot"
                            onClick={() => void forgotPassword()}
                            disabled={busy !== null}
                          >
                            {busy === "forgot" ? "sending…" : "forgot?"}
                          </button>
                        ) : null}
                      </div>
                      <div className="landing-auth__password">
                        <input
                          id="landing-auth-password"
                          className="landing-auth__input"
                          name="password"
                          type={showPassword ? "text" : "password"}
                          autoComplete={emailMode === "signup" ? "new-password" : "current-password"}
                          placeholder={emailMode === "signup" ? "min 8 characters" : "••••••••"}
                          value={password}
                          onChange={(event) => setPassword(event.target.value)}
                        />
                        <button
                          type="button"
                          className="landing-auth__password-toggle"
                          onClick={() => setShowPassword((current) => !current)}
                          aria-label={showPassword ? "Hide password" : "Show password"}
                          aria-pressed={showPassword}
                          disabled={busy !== null}
                        >
                          {showPassword ? (
                            <EyeOff size={14} strokeWidth={1.6} aria-hidden="true" />
                          ) : (
                            <Eye size={14} strokeWidth={1.6} aria-hidden="true" />
                          )}
                          {showPassword ? "hide" : "show"}
                        </button>
                      </div>
                    </div>

                    <button
                      type="submit"
                      className="wall-button wall-button--primary landing-auth__submit"
                      disabled={busy !== null}
                    >
                      {busy === "email" ? <Loader2 size={14} className="spin" /> : null}
                      {busy === "email"
                        ? emailMode === "signup"
                          ? "creating…"
                          : "signing in…"
                        : emailMode === "signup"
                          ? "create account"
                          : "continue"}
                    </button>
                  </form>
                </>
              ) : null}

              {message ? (
                <p
                  className={`landing-auth__message landing-auth__message--${message.kind}`}
                  role={message.kind === "error" ? "alert" : "status"}
                >
                  {message.text}
                </p>
              ) : null}

              {!syncOpen &&
              pendingVerificationEmail &&
              availableProviders.emailDelivery ? (
                <div className="landing-auth__resend">
                  <span>Didn&apos;t get the email?</span>
                  <button
                    type="button"
                    className="landing-auth__forgot"
                    onClick={() => void resendVerification()}
                    disabled={busy !== null}
                  >
                    {busy === "resend" ? "sending…" : "resend verification email"}
                  </button>
                </div>
              ) : null}

              {!syncOpen ? (
                <div className="landing-auth__links">
                  <button
                    ref={startRef}
                    type="button"
                    className="landing-auth__link landing-auth__link--local"
                    onClick={() => void createPond()}
                    disabled={busy !== null}
                  >
                    {busy === "create" ? "creating…" : "skip sign-in"}
                  </button>
                  <span className="landing-auth__dot" aria-hidden="true">
                    ·
                  </span>
                  <button
                    type="button"
                    className="landing-auth__link"
                    onClick={openSync}
                    disabled={busy !== null}
                  >
                    sync code
                  </button>
                </div>
              ) : null}
            </section>
          </div>
        </div>
      </section>
      {!authOpen ? <LandingExplainer /> : null}
    </main>
  );
};

export { LandingView as default };
