import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

const file = path.join(os.tmpdir(), `pinboard-auth-test-${process.pid}-${Date.now()}.db`);

type AuthModule = typeof import("./auth");
type DbModule = typeof import("./db");

let authModule: AuthModule;
let dbModule: DbModule;

beforeAll(async () => {
  process.env.DATABASE_PATH = file;
  process.env.BETTER_AUTH_URL = "http://localhost:3000";
  process.env.BETTER_AUTH_SECRET = "test-secret-0000000000000000000000000000000000000000";
  process.env.CORS_ORIGIN = "https://extension.example";
  process.env.WEBAUTHN_ORIGIN = "http://localhost:3000";
  process.env.WEBAUTHN_RP_ID = "localhost";
  delete process.env.GOOGLE_CLIENT_ID;
  delete process.env.GOOGLE_CLIENT_SECRET;
  delete process.env.GITHUB_CLIENT_ID;
  delete process.env.GITHUB_CLIENT_SECRET;
  delete process.env.RESEND_API_KEY;
  delete process.env.EMAIL_FROM;

  authModule = await import("./auth");
  dbModule = await import("./db");
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

afterAll(() => {
  try {
    dbModule.getDb().close();
  } finally {
    const globalRef = globalThis as typeof globalThis & { __pinboardDb?: unknown };
    delete globalRef.__pinboardDb;
  }
  for (const suffix of ["", "-wal", "-shm"]) fs.rmSync(`${file}${suffix}`, { force: true });
});

describe("auth config", () => {
  it("wires email/password, verification, reset, passkey, and safe account linking", () => {
    const options = authModule.auth.options;

    expect(options.baseURL).toBe("http://localhost:3000");
    expect(options.emailAndPassword?.enabled).toBe(true);
    expect(options.emailAndPassword?.requireEmailVerification).toBe(false);
    expect(options.emailVerification?.sendOnSignUp).toBe(false);
    expect(options.emailVerification?.sendVerificationEmail).toBeTypeOf("function");
    expect(options.emailAndPassword?.sendResetPassword).toBeTypeOf("function");
    expect(options.account?.accountLinking?.disableImplicitLinking).toBe(true);

    const pluginIds = (options.plugins ?? []).map((plugin) => plugin.id);
    expect(pluginIds).toContain("passkey");
    expect(pluginIds.at(-1)).toBe("next-cookies");
  });

  it("leaves unconfigured OAuth providers out of the config", () => {
    const providers = authModule.auth.options.socialProviders;

    expect(providers?.google).toBeUndefined();
    expect(providers?.github).toBeUndefined();
  });

  it("creates the Better Auth tables through the app migration runner", () => {
    const names = dbModule
      .getDb()
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .pluck()
      .all() as string[];

    expect(names).toEqual(
      expect.arrayContaining(["user", "session", "account", "verification", "passkey", "schema_migrations"]),
    );
  });

  it("signs up against the vendored schema without requiring verification when email delivery is off", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const email = `signup-${Date.now()}@example.com`;

    const result = await authModule.auth.api.signUpEmail({
      body: {
        email,
        name: "Test User",
        password: "correct horse battery staple",
      },
    });

    expect(result.user.email).toBe(email);
    expect(result.token).toBeTruthy();
    expect(info).not.toHaveBeenCalled();

    const db = dbModule.getDb();
    expect(db.prepare("SELECT email FROM user WHERE email = ?").pluck().get(email)).toBe(email);
    expect(
      db.prepare("SELECT providerId FROM account WHERE userId = ?").pluck().get(result.user.id),
    ).toBe("credential");
  });
});

describe("auth config with email delivery configured", () => {
  it("requires verification and sends on sign-up when Resend is configured", async () => {
    process.env.RESEND_API_KEY = "re_test_key";
    process.env.EMAIL_FROM = "pond@example.com";
    vi.resetModules();
    try {
      const configured = await import("./auth");
      const options = configured.auth.options;

      expect(configured.isEmailDeliveryConfigured()).toBe(true);
      expect(options.emailAndPassword?.requireEmailVerification).toBe(true);
      expect(options.emailVerification?.sendOnSignUp).toBe(true);
    } finally {
      delete process.env.RESEND_API_KEY;
      delete process.env.EMAIL_FROM;
      vi.resetModules();
    }
  });
});

describe("auth config helpers", () => {
  it("enables an OAuth provider only when both credentials exist", () => {
    const partial = authModule.buildSocialProviders({
      NODE_ENV: "test",
      GOOGLE_CLIENT_ID: "google-id",
    } as NodeJS.ProcessEnv);
    expect(partial.google).toBeUndefined();

    const google = authModule.buildSocialProviders({
      NODE_ENV: "test",
      GOOGLE_CLIENT_ID: "google-id",
      GOOGLE_CLIENT_SECRET: "google-secret",
    } as NodeJS.ProcessEnv);
    expect(google.google).toMatchObject({ clientId: "google-id", clientSecret: "google-secret" });
    expect(google.github).toBeUndefined();

    const both = authModule.buildSocialProviders({
      NODE_ENV: "test",
      GOOGLE_CLIENT_ID: "google-id",
      GOOGLE_CLIENT_SECRET: "google-secret",
      GITHUB_CLIENT_ID: "github-id",
      GITHUB_CLIENT_SECRET: "github-secret",
    } as NodeJS.ProcessEnv);
    expect(both.github).toMatchObject({ clientId: "github-id", clientSecret: "github-secret" });
  });

  it("builds trusted origins without promoting the CORS wildcard", () => {
    expect(
      authModule.resolveTrustedOrigins({
        NODE_ENV: "test",
        BETTER_AUTH_URL: "https://pond.example/",
        WEBAUTHN_ORIGIN: "https://pond.example, chrome-extension://passkeys",
        CORS_ORIGIN: "*",
      } as NodeJS.ProcessEnv),
    ).toEqual(["https://pond.example", "chrome-extension://passkeys"]);
  });

  it("derives the WebAuthn RP ID from env or the base URL", () => {
    expect(
      authModule.resolveRpID({
        NODE_ENV: "test",
        BETTER_AUTH_URL: "https://pond.example",
        WEBAUTHN_RP_ID: "login.pond.example",
      } as NodeJS.ProcessEnv),
    ).toBe("login.pond.example");
    expect(
      authModule.resolveRpID({
        NODE_ENV: "test",
        BETTER_AUTH_URL: "https://pond.example",
      } as NodeJS.ProcessEnv),
    ).toBe("pond.example");
    expect(authModule.resolveRpID({ NODE_ENV: "test" } as NodeJS.ProcessEnv)).toBe("localhost");
  });
});

describe("auth email delivery", () => {
  const email = {
    to: "user@example.com",
    subject: "Verify your pond email",
    text: "Open this link: https://pond.example/api/auth/verify-email?token=abc",
    html: "<p>Verify</p>",
  };

  it("logs the action URL in development when Resend is not configured", async () => {
    expect(authModule.isEmailDeliveryConfigured({ NODE_ENV: "test" } as NodeJS.ProcessEnv)).toBe(false);
    const info = vi.spyOn(console, "info").mockImplementation(() => {});

    await authModule.sendAuthEmail(email, {
      NODE_ENV: "development",
    } as NodeJS.ProcessEnv);

    expect(info).toHaveBeenCalledWith(expect.stringContaining("https://pond.example/api/auth/verify-email"));
  });

  it("fails loudly in production when email delivery is missing", async () => {
    await expect(
      authModule.sendAuthEmail(email, { NODE_ENV: "production" } as NodeJS.ProcessEnv),
    ).rejects.toThrow(/not configured/);
  });

  it("sends through the Resend HTTPS API when credentials exist", async () => {
    const fetchMock = vi.fn(async (...args: Parameters<typeof fetch>) => {
      void args;
      return new Response(null, { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    await authModule.sendAuthEmail(email, {
      NODE_ENV: "test",
      RESEND_API_KEY: "re_test_key",
      EMAIL_FROM: "pond@example.com",
    } as NodeJS.ProcessEnv);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.resend.com/emails");
    expect(JSON.parse(String(init.body))).toMatchObject({
      from: "pond@example.com",
      to: ["user@example.com"],
      subject: email.subject,
    });
  });

  it("surfaces Resend rejections", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 422 })));

    await expect(
      authModule.sendAuthEmail(email, {
        NODE_ENV: "test",
        RESEND_API_KEY: "re_test_key",
        EMAIL_FROM: "pond@example.com",
      } as NodeJS.ProcessEnv),
    ).rejects.toThrow(/status 422/);
  });
});
