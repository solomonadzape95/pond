/**
 * Pond quota limits and the one error type the sync boundary maps to 507.
 *
 * Record size is the stored ciphertext footprint, not the decrypted pin size:
 * `nonce` and `ciphertext` are the only per-record payload columns the server
 * keeps, so the quota counter can be maintained inside the same transaction as
 * the record upsert.
 */
export const POND_QUOTA = {
  maxRecords: 20_000,
  maxBytes: 200 * 1024 * 1024,
  maxRecordBytes: 512 * 1024,
} as const;

export type QuotaKind = "records" | "bytes" | "record";

export class QuotaExceededError extends Error {
  constructor(
    readonly kind: QuotaKind,
    message = "quota exceeded",
  ) {
    super(message);
    this.name = "QuotaExceededError";
  }
}

export const recordSizeBytes = (record: { nonce: string; ciphertext: string }): number =>
  Buffer.byteLength(record.nonce, "utf8") + Buffer.byteLength(record.ciphertext, "utf8");

export const assertRecordSize = (record: { nonce: string; ciphertext: string }): void => {
  if (recordSizeBytes(record) > POND_QUOTA.maxRecordBytes) {
    throw new QuotaExceededError("record", "record exceeds the per-record quota");
  }
};

export const assertPondBytes = (bytes: number): void => {
  if (bytes > POND_QUOTA.maxBytes) {
    throw new QuotaExceededError("bytes", "pond exceeds the storage quota");
  }
};

export const assertPondRecords = (records: number): void => {
  if (records > POND_QUOTA.maxRecords) {
    throw new QuotaExceededError("records", "pond exceeds the record quota");
  }
};
