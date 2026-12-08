import { base64UrlToBytes } from "./crypto";

/**
 * Device-local DEK storage.
 *
 * A non-extractable AES-GCM key is generated once per browser profile and
 * kept in IndexedDB as a structured-cloned `CryptoKey`. Each pond DEK is
 * encrypted with that device key before being stored, so the plaintext DEK
 * never reaches localStorage or disk. The unwrapped DEK is cached in memory
 * for the current session only.
 *
 * All operations degrade to `false`/`null` when IndexedDB or WebCrypto is
 * unavailable; callers should treat that as "this device cannot remember the
 * pond key".
 */

const DB_VERSION = 1;
const DEVICE_KEY_STORE = "deviceKeys";
const SEALED_DEK_STORE = "sealedDeks";
const DEVICE_KEY_ID = "default";
const RECORD_VERSION = 1;
const DEK_BYTES = 32;
const IV_BYTES = 12;
const AAD_PREFIX = "pinboard-dek-v1:";

type DeviceKeyRecord = {
  id: string;
  version: 1;
  key: CryptoKey;
};

type SealedDekRecord = {
  pondId: string;
  version: 1;
  iv: Uint8Array;
  ciphertext: ArrayBuffer;
  updatedAt: number;
};

const encoder = new TextEncoder();

const toBytes = (value: ArrayBuffer | ArrayBufferView | string): Uint8Array<ArrayBuffer> => {
  let view: Uint8Array;
  if (typeof value === "string") {
    view = base64UrlToBytes(value);
  } else if (value instanceof ArrayBuffer) {
    view = new Uint8Array(value);
  } else {
    view = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  }

  const copy = new Uint8Array(view.byteLength);
  copy.set(view);
  return copy;
};

/** Core DEKs are base64url; raw bytes are accepted for new local ponds. */
export type DekBytes = Uint8Array | ArrayBuffer | string;

export type Keyring = {
  sealDek: (pondId: string, dek: DekBytes) => Promise<boolean>;
  unsealDek: (pondId: string) => Promise<Uint8Array | null>;
  forgetDek: (pondId: string) => Promise<void>;
};

/**
 * Creates a keyring backed by its own IndexedDB database. The web app and the
 * extension each use one, so their device keys never mix.
 */
export const createKeyring = (dbName: string): Keyring => {
  const cache = new Map<string, Uint8Array>();
  let dbPromise: Promise<IDBDatabase> | null = null;
  let deviceKeyPromise: Promise<CryptoKey | null> | null = null;

  const aad = (pondId: string) => encoder.encode(`${AAD_PREFIX}${pondId}`);

  const requestResult = <T>(request: IDBRequest<T>): Promise<T> =>
    new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error("IndexedDB request failed"));
    });

  const transactionDone = (transaction: IDBTransaction): Promise<void> =>
    new Promise((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onerror = () =>
        reject(transaction.error ?? new Error("IndexedDB transaction failed"));
      transaction.onabort = () =>
        reject(transaction.error ?? new Error("IndexedDB transaction aborted"));
    });

  const openDb = (): Promise<IDBDatabase> => {
    if (dbPromise) return dbPromise;

    dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      if (typeof indexedDB === "undefined") {
        reject(new Error("IndexedDB is unavailable"));
        return;
      }

      let request: IDBOpenDBRequest;
      try {
        request = indexedDB.open(dbName, DB_VERSION);
      } catch (cause) {
        reject(cause);
        return;
      }

      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(DEVICE_KEY_STORE)) {
          db.createObjectStore(DEVICE_KEY_STORE, { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains(SEALED_DEK_STORE)) {
          db.createObjectStore(SEALED_DEK_STORE, { keyPath: "pondId" });
        }
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        resolve(db);
      };
      request.onerror = () => reject(request.error ?? new Error("Could not open IndexedDB"));
      request.onblocked = () => reject(new Error("IndexedDB upgrade is blocked"));
    }).catch((cause) => {
      dbPromise = null;
      throw cause;
    });

    return dbPromise;
  };

  const getRecord = async <T>(store: string, key: IDBValidKey): Promise<T | undefined> => {
    const db = await openDb();
    return requestResult<T | undefined>(
      db.transaction(store, "readonly").objectStore(store).get(key),
    );
  };

  const putRecord = async (store: string, value: unknown): Promise<void> => {
    const db = await openDb();
    const transaction = db.transaction(store, "readwrite");
    transaction.objectStore(store).put(value);
    await transactionDone(transaction);
  };

  const deleteRecord = async (store: string, key: IDBValidKey): Promise<void> => {
    const db = await openDb();
    const transaction = db.transaction(store, "readwrite");
    transaction.objectStore(store).delete(key);
    await transactionDone(transaction);
  };

  const isAesGcmKey = (value: unknown): value is CryptoKey => {
    if (typeof value !== "object" || value === null) return false;
    const key = value as CryptoKey;
    return key.type === "secret" && key.algorithm?.name === "AES-GCM";
  };

  const loadOrCreateDeviceKey = async (): Promise<CryptoKey | null> => {
    const cryptoApi = globalThis.crypto;
    if (!cryptoApi?.subtle) return null;

    const existing = await getRecord<DeviceKeyRecord>(DEVICE_KEY_STORE, DEVICE_KEY_ID);
    if (existing) return isAesGcmKey(existing.key) ? existing.key : null;

    const key = await cryptoApi.subtle.generateKey(
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"],
    );

    await putRecord(DEVICE_KEY_STORE, {
      id: DEVICE_KEY_ID,
      version: RECORD_VERSION,
      key,
    } satisfies DeviceKeyRecord);

    return key;
  };

  const getDeviceKey = async (): Promise<CryptoKey | null> => {
    if (deviceKeyPromise) return deviceKeyPromise;

    const pending = loadOrCreateDeviceKey();
    deviceKeyPromise = pending;
    try {
      const key = await pending;
      if (!key) deviceKeyPromise = null;
      return key;
    } catch {
      deviceKeyPromise = null;
      return null;
    }
  };

  /**
   * Encrypts `dek` with the device key and stores it for `pondId`.
   * Returns false for an invalid DEK, unavailable storage, or a failed write.
   */
  const sealDek = async (pondId: string, dek: DekBytes): Promise<boolean> => {
    if (!pondId) return false;

    let plaintext: Uint8Array<ArrayBuffer>;
    try {
      plaintext = toBytes(dek);
    } catch {
      return false;
    }
    if (plaintext.byteLength !== DEK_BYTES) return false;

    try {
      const cryptoApi = globalThis.crypto;
      const deviceKey = await getDeviceKey();
      if (!cryptoApi?.subtle || !deviceKey) return false;

      const iv = cryptoApi.getRandomValues(new Uint8Array(IV_BYTES));
      const ciphertext = await cryptoApi.subtle.encrypt(
        { name: "AES-GCM", iv, additionalData: aad(pondId) },
        deviceKey,
        plaintext,
      );

      await putRecord(SEALED_DEK_STORE, {
        pondId,
        version: RECORD_VERSION,
        iv,
        ciphertext,
        updatedAt: Date.now(),
      } satisfies SealedDekRecord);

      cache.set(pondId, new Uint8Array(plaintext));
      return true;
    } catch {
      return false;
    }
  };

  /**
   * Returns a copy of the pond DEK from the session cache or IndexedDB.
   * Returns null when the device key or sealed record is missing or invalid.
   */
  const unsealDek = async (pondId: string): Promise<Uint8Array | null> => {
    if (!pondId) return null;

    const cached = cache.get(pondId);
    if (cached) return new Uint8Array(cached);

    try {
      const cryptoApi = globalThis.crypto;
      const deviceKey = await getDeviceKey();
      if (!cryptoApi?.subtle || !deviceKey) return null;

      const record = await getRecord<SealedDekRecord>(SEALED_DEK_STORE, pondId);
      if (!record || record.version !== RECORD_VERSION) return null;

      const plaintext = await cryptoApi.subtle.decrypt(
        {
          name: "AES-GCM",
          iv: toBytes(record.iv),
          additionalData: aad(pondId),
        },
        deviceKey,
        record.ciphertext,
      );

      const bytes = new Uint8Array(plaintext);
      if (bytes.byteLength !== DEK_BYTES) return null;

      cache.set(pondId, bytes);
      return new Uint8Array(bytes);
    } catch {
      return null;
    }
  };

  /** Drops the session cache and the persisted sealed DEK for a pond. */
  const forgetDek = async (pondId: string): Promise<void> => {
    cache.delete(pondId);
    if (!pondId) return;
    try {
      await deleteRecord(SEALED_DEK_STORE, pondId);
    } catch {
      // Best effort: the in-memory copy is already gone.
    }
  };

  return { sealDek, unsealDek, forgetDek };
};
