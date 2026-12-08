import { getDb } from "./db";

export type AuthAuditEvent =
  | "pond.create"
  | "pond.claim"
  | "device.issue"
  | "device.revoke"
  | "device.connect_code"
  | "device.connect"
  | "account.delete";

/**
 * Security-relevant events only. Never pass key material, raw device tokens,
 * connect codes, or ciphertext into `detail`.
 */
export const recordAuthAudit = (
  event: AuthAuditEvent,
  options: {
    userId?: string | null;
    ip?: string | null;
    detail?: Record<string, unknown>;
    at?: number;
  } = {},
): void => {
  const db = getDb();
  db.prepare(
    `INSERT INTO auth_audit (user_id, event, ip, detail, created_at) VALUES (?, ?, ?, ?, ?)`,
  ).run(
    options.userId ?? null,
    event,
    options.ip ?? null,
    options.detail ? JSON.stringify(options.detail) : null,
    options.at ?? Date.now(),
  );
};
