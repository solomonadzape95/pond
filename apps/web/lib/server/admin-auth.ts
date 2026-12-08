import { createHmac, timingSafeEqual } from "node:crypto";

export const ADMIN_COOKIE = "pond_admin";
export const ADMIN_SESSION_MS = 12 * 60 * 60 * 1000;

const sessionSecret = (): string | null => {
  const secret = process.env.ADMIN_SESSION_SECRET?.trim() || process.env.ADMIN_PASSWORD?.trim();
  return secret || null;
};

export const isAdminConfigured = (): boolean =>
  Boolean(process.env.ADMIN_PASSWORD?.trim());

export const verifyAdminPassword = (input: string): boolean => {
  const expected = process.env.ADMIN_PASSWORD?.trim();
  if (!expected) return false;

  const given = Buffer.from(input.trim());
  const wanted = Buffer.from(expected);
  return given.length === wanted.length && timingSafeEqual(given, wanted);
};

const sign = (payload: string, secret: string): string =>
  createHmac("sha256", secret).update(`pond-admin-session:${payload}`).digest("base64url");

export const createAdminSession = (now = Date.now()): string | null => {
  const secret = sessionSecret();
  if (!secret) return null;

  const expires = String(now + ADMIN_SESSION_MS);
  return `${expires}.${sign(expires, secret)}`;
};

export const verifyAdminSession = (value: string | null | undefined): boolean => {
  if (!value) return false;

  const secret = sessionSecret();
  if (!secret) return false;

  const [payload, signature] = value.split(".");
  if (!payload || !signature) return false;

  const expires = Number(payload);
  if (!Number.isSafeInteger(expires) || expires <= Date.now()) return false;

  const expected = sign(payload, secret);
  const given = Buffer.from(signature);
  const wanted = Buffer.from(expected);

  return given.length === wanted.length && timingSafeEqual(given, wanted);
};

export const adminCookieOptions = () => ({
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/",
  maxAge: Math.floor(ADMIN_SESSION_MS / 1000),
});
