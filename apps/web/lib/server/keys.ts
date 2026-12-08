import { randomBytes } from "node:crypto";
import type { WrapBlob } from "@pinboard/core";
import { z } from "zod";
import { getDb } from "./db";
import { HttpError } from "./http";

const BASE64URL = /^[A-Za-z0-9_-]+$/;

const base64UrlBytes = (bytes: number) =>
  z
    .string()
    .regex(BASE64URL, "must be base64url")
    .refine((value) => Buffer.from(value, "base64url").length === bytes, {
      message: `must decode to ${bytes} bytes`,
    });

/**
 * The wire format is the frozen core `WrapBlob`. A strict object rejects any
 * extra field, which is what keeps plaintext key material (`dek`,
 * `recoveryCode`, `prfOutput`, ...) from ever reaching the database.
 */
export const wrapBlobSchema = z
  .strictObject({
    version: z.literal(1),
    kdf: z.enum(["prf-hkdf-sha256", "recovery-hkdf-sha256"]),
    kdfSalt: base64UrlBytes(32),
    nonce: base64UrlBytes(12),
    wrappedKey: base64UrlBytes(48),
    prfSalt: z.string().regex(BASE64URL).optional(),
    credentialId: z.string().regex(BASE64URL).optional(),
  })
  .superRefine((blob, ctx) => {
    if (blob.kdf === "prf-hkdf-sha256") {
      if (!blob.prfSalt) {
        ctx.addIssue({ code: "custom", message: "prfSalt is required for a PRF wrap", path: ["prfSalt"] });
      }
      if (!blob.credentialId) {
        ctx.addIssue({
          code: "custom",
          message: "credentialId is required for a PRF wrap",
          path: ["credentialId"],
        });
      }
      return;
    }

    if (blob.prfSalt !== undefined) {
      ctx.addIssue({ code: "custom", message: "recovery wraps cannot carry prfSalt", path: ["prfSalt"] });
    }
    if (blob.credentialId !== undefined) {
      ctx.addIssue({
        code: "custom",
        message: "recovery wraps cannot carry credentialId",
        path: ["credentialId"],
      });
    }
  });

export type PondKeyRow = {
  id: string;
  board_id: string;
  version: number;
  kdf: WrapBlob["kdf"];
  kdf_salt: string;
  kdf_params: string | null;
  wrap_alg: string;
  nonce: string;
  wrapped_key: string;
  prf_salt: string | null;
  credential_id: string;
  created_at: number;
  revoked_at: number | null;
};

export type PondKeyView = {
  id: string;
  version: number;
  kdf: WrapBlob["kdf"];
  kdfSalt: string;
  wrapAlg: string;
  nonce: string;
  wrappedKey: string;
  prfSalt: string | null;
  credentialId: string | null;
  createdAt: number;
  revokedAt: number | null;
};

export const keyView = (row: PondKeyRow): PondKeyView => ({
  id: row.id,
  version: row.version,
  kdf: row.kdf,
  kdfSalt: row.kdf_salt,
  wrapAlg: row.wrap_alg,
  nonce: row.nonce,
  wrappedKey: row.wrapped_key,
  prfSalt: row.prf_salt,
  credentialId: row.credential_id || null,
  createdAt: row.created_at,
  revokedAt: row.revoked_at,
});

const KEY_COLUMNS = `id, board_id, version, kdf, kdf_salt, kdf_params, wrap_alg, nonce,
  wrapped_key, prf_salt, credential_id, created_at, revoked_at`;

export const listPondKeys = (boardId: string): PondKeyRow[] => {
  const db = getDb();
  return db
    .prepare(`SELECT ${KEY_COLUMNS} FROM pond_keys WHERE board_id = ? ORDER BY created_at ASC`)
    .all(boardId) as PondKeyRow[];
};

export const parseWrapBlobs = (input: unknown): WrapBlob[] => {
  if (!Array.isArray(input) || input.length === 0 || input.length > 20) {
    throw new HttpError(400, "wraps must be an array of 1 to 20 wrapped keys");
  }

  return input.map((value, index) => {
    const parsed = wrapBlobSchema.safeParse(value);
    if (!parsed.success) {
      throw new HttpError(400, `invalid wrapped key at index ${index}`);
    }
    return parsed.data as WrapBlob;
  });
};

/**
 * Upsert wraps by (board, version, kdf, credential). A replayed PUT refreshes
 * the envelope but does not silently un-revoke a previously revoked wrap.
 */
export const putPondKeys = (boardId: string, input: unknown): PondKeyRow[] => {
  const blobs = parseWrapBlobs(input);
  const db = getDb();

  const upsert = db.prepare(
    `INSERT INTO pond_keys (
       id, board_id, version, kdf, kdf_salt, kdf_params, wrap_alg, nonce,
       wrapped_key, prf_salt, credential_id, created_at, revoked_at
     ) VALUES (?, ?, ?, ?, ?, NULL, 'AES-GCM-256', ?, ?, ?, ?, ?, NULL)
     ON CONFLICT(board_id, version, kdf, credential_id) DO UPDATE SET
       kdf_salt = excluded.kdf_salt,
       wrap_alg = excluded.wrap_alg,
       nonce = excluded.nonce,
       wrapped_key = excluded.wrapped_key,
       prf_salt = excluded.prf_salt,
       created_at = excluded.created_at`,
  );
  const bumpVersion = db.prepare(
    "UPDATE boards SET key_version = MAX(key_version, ?) WHERE id = ?",
  );

  const tx = db.transaction(() => {
    const now = Date.now();
    for (const blob of blobs) {
      upsert.run(
        randomBytes(16).toString("base64url"),
        boardId,
        blob.version,
        blob.kdf,
        blob.kdfSalt,
        blob.nonce,
        blob.wrappedKey,
        blob.prfSalt ?? null,
        blob.credentialId ?? "",
        now,
      );
    }
    bumpVersion.run(Math.max(...blobs.map((blob) => blob.version)), boardId);
  });
  tx.immediate();

  return listPondKeys(boardId);
};
