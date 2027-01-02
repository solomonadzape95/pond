import { passkey } from "@better-auth/passkey";
import { betterAuth, type BetterAuthOptions } from "better-auth";
import { nextCookies } from "better-auth/next-js";
import { getDb } from "./db";

const APP_NAME = "pond";
const RESEND_ENDPOINT = "https://api.resend.com/emails";

type AuthEmail = {
  to: string;
  subject: string;
  text: string;
  html: string;
};

type SocialProviders = NonNullable<BetterAuthOptions["socialProviders"]>;

const trimmed = (value: string | undefined): string | undefined => {
  const next = value?.trim();
  return next || undefined;
};

const splitOrigins = (value: string | undefined): string[] => {
  if (!value) return [];
  return value
    .split(",")
    .map((origin) => origin.trim().replace(/\/+$/, ""))
    .filter((origin) => origin.length > 0 && origin !== "*" && origin !== "null");
};

export const resolveBaseURL = (env: NodeJS.ProcessEnv = process.env): string | undefined => {
  const value = trimmed(env.BETTER_AUTH_URL) ?? trimmed(env.NEXT_PUBLIC_APP_URL);
  return value?.replace(/\/+$/, "");
};

/**
 * Origins Better Auth accepts for callbacks, redirects, and CSRF checks.
 * Never promote the development `CORS_ORIGIN=*` wildcard into auth trust.
 */
export const resolveTrustedOrigins = (env: NodeJS.ProcessEnv = process.env): string[] => {
  const origins = [
    resolveBaseURL(env),
    ...splitOrigins(env.WEBAUTHN_ORIGIN),
    ...splitOrigins(env.CORS_ORIGIN),
  ].filter((origin): origin is string => Boolean(origin));

  return [...new Set(origins)];
};

export const resolveRpID = (env: NodeJS.ProcessEnv = process.env): string => {
  const configured = trimmed(env.WEBAUTHN_RP_ID);
  if (configured) return configured;

  const baseURL = resolveBaseURL(env);
  if (baseURL) {
    try {
      return new URL(baseURL).hostname;
    } catch {
      // Fall through to the local default when the env value is malformed.
    }
  }

  return "localhost";
};

export const resolveRpName = (env: NodeJS.ProcessEnv = process.env): string =>
  trimmed(env.WEBAUTHN_RP_NAME) ?? APP_NAME;

export const buildSocialProviders = (env: NodeJS.ProcessEnv = process.env): SocialProviders => {
  const providers: SocialProviders = {};

  const googleClientId = trimmed(env.GOOGLE_CLIENT_ID);
  const googleClientSecret = trimmed(env.GOOGLE_CLIENT_SECRET);
  if (googleClientId && googleClientSecret) {
    providers.google = { clientId: googleClientId, clientSecret: googleClientSecret };
  }

  const githubClientId = trimmed(env.GITHUB_CLIENT_ID);
  const githubClientSecret = trimmed(env.GITHUB_CLIENT_SECRET);
  if (githubClientId && githubClientSecret) {
    providers.github = { clientId: githubClientId, clientSecret: githubClientSecret };
  }

  return providers;
};

export const isEmailDeliveryConfigured = (env: NodeJS.ProcessEnv = process.env): boolean =>
  Boolean(trimmed(env.RESEND_API_KEY) && trimmed(env.EMAIL_FROM));

const escapeHtml = (value: string): string =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

/**
 * Resend's HTTPS API is used because Render blocks SMTP ports. In development,
 * missing mail credentials fall back to logging the one-time URL. In
 * production a missing configuration is an explicit error, never a silent
 * no-op.
 */
export const sendAuthEmail = async (
  email: AuthEmail,
  env: NodeJS.ProcessEnv = process.env,
): Promise<void> => {
  const apiKey = trimmed(env.RESEND_API_KEY);
  const from = trimmed(env.EMAIL_FROM);

  if (!apiKey || !from) {
    // `next start` is NODE_ENV=production even on a developer machine. Allow
    // an explicit local-only escape hatch so verification/reset links can be
    // copied from the console without weakening production defaults.
    if (env.NODE_ENV === "production" && env.AUTH_EMAIL_LOG !== "1") {
      throw new Error("Email delivery is not configured: set RESEND_API_KEY and EMAIL_FROM.");
    }
    console.info(`[auth] ${email.subject} -> ${email.to}\n${email.text}`);
    return;
  }

  const response = await fetch(RESEND_ENDPOINT, {
    method: "POST",
    headers: {
      authorization: `Bearer ${apiKey}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      from,
      to: [email.to],
      subject: email.subject,
      text: email.text,
      html: email.html,
    }),
  });

  if (!response.ok) {
    throw new Error(`Resend rejected the auth email with status ${response.status}.`);
  }
};

const verificationEmail = (to: string, url: string): AuthEmail => ({
  to,
  subject: `Verify your ${APP_NAME} email`,
  text: `Confirm your email address for ${APP_NAME}:\n\n${url}\n\nThis link expires in one hour.`,
  html: `<p>Confirm your email address for ${APP_NAME}:</p><p><a href="${escapeHtml(url)}">Verify email</a></p><p>This link expires in one hour.</p>`,
});

const passwordResetEmail = (to: string, url: string): AuthEmail => ({
  to,
  subject: `Reset your ${APP_NAME} password`,
  text: `Reset the password for your ${APP_NAME} account:\n\n${url}\n\nIf you did not request this, you can ignore this email.`,
  html: `<p>Reset the password for your ${APP_NAME} account:</p><p><a href="${escapeHtml(url)}">Reset password</a></p><p>If you did not request this, you can ignore this email.</p>`,
});

const webauthnOrigins = splitOrigins(process.env.WEBAUTHN_ORIGIN);

export const auth = betterAuth({
  appName: APP_NAME,
  database: getDb(),
  baseURL: resolveBaseURL(),
  secret: trimmed(process.env.BETTER_AUTH_SECRET),
  trustedOrigins: resolveTrustedOrigins(),
  account: {
    accountLinking: {
      disableImplicitLinking: true,
    },
  },
  emailAndPassword: {
    enabled: true,
    // Without a mail provider nobody can click a verification link, so
    // requiring verification would lock every new email account out.
    requireEmailVerification: isEmailDeliveryConfigured(),
    revokeSessionsOnPasswordReset: true,
    sendResetPassword: async ({ user, url }) => {
      await sendAuthEmail(passwordResetEmail(user.email, url));
    },
  },
  emailVerification: {
    sendOnSignUp: isEmailDeliveryConfigured(),
    autoSignInAfterVerification: true,
    sendVerificationEmail: async ({ user, url }) => {
      await sendAuthEmail(verificationEmail(user.email, url));
    },
  },
  socialProviders: buildSocialProviders(),
  plugins: [
    passkey({
      rpID: resolveRpID(),
      rpName: resolveRpName(),
      ...(webauthnOrigins.length > 0 ? { origin: webauthnOrigins } : {}),
    }),
    // Must stay last so Better Auth can write cookies through next/headers.
    nextCookies(),
  ],
});
