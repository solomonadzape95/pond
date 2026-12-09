import {
  base64UrlToBytes,
  bytesToBase64Url,
  unwrapDekWithPrf,
  wrapDekWithPrf,
  type PrfWrapBlob,
} from "@pinboard/core";
import { putPondKeys } from "./api";
import { sealDek } from "./keyring";
import { findPrfWraps } from "./pond-flow";

/**
 * Passkey (WebAuthn PRF) wrapping of the pond DEK.
 *
 * The passkey is used only as a key source. Its PRF output is HKDF input for
 * an AES-GCM wrap of the DEK; the output, the DEK, and the PRF salt's result
 * never leave the browser. The server stores the opaque wrap, the per-
 * credential PRF salt, and the credential id.
 *
 * These credentials are separate from Better Auth's sign-in passkeys. There is
 * no server ceremony to verify: a forged assertion cannot produce the PRF
 * output, so it cannot unwrap the key.
 *
 * PRF support varies (Chrome 116+, Firefox 139+ desktop; Safari and synced
 * passkeys need real-device checks). The recovery wrap always stays in place.
 */

export type PasskeyErrorCode =
  | "unsupported"
  | "prf_unavailable"
  | "cancelled"
  | "no_passkey"
  | "unwrap_failed";

export class PasskeyError extends Error {
  constructor(
    readonly code: PasskeyErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "PasskeyError";
  }
}

type PrfValues = { first: BufferSource };
type PrfExtensionInputs = {
  prf: { eval?: PrfValues; evalByCredential?: Record<string, PrfValues> };
};
type PrfExtensionOutputs = {
  prf?: { enabled?: boolean; results?: { first?: ArrayBuffer } };
};

const randomBytes = (length: number): Uint8Array<ArrayBuffer> =>
  globalThis.crypto.getRandomValues(new Uint8Array(length));

const copyBytes = (bytes: Uint8Array): Uint8Array<ArrayBuffer> => {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy;
};

const rpId = (): string => window.location.hostname;

/** True when the browser has WebAuthn at all. PRF is only known after a ceremony. */
export const passkeysAvailable = (): boolean =>
  typeof window !== "undefined" &&
  typeof window.PublicKeyCredential === "function" &&
  typeof navigator.credentials?.create === "function";

const prfOutputOf = (credential: PublicKeyCredential): ArrayBuffer | undefined =>
  (credential.getClientExtensionResults() as PrfExtensionOutputs).prf?.results?.first;

const mapCeremonyError = (cause: unknown): PasskeyError => {
  if (cause instanceof PasskeyError) return cause;
  if (cause instanceof DOMException && cause.name === "NotAllowedError") {
    return new PasskeyError("cancelled", "The passkey prompt was cancelled or timed out.");
  }
  return new PasskeyError("unsupported", "This browser could not use a passkey here.");
};

const assert = async (
  credentialIds: string[],
  evalByCredential: Record<string, PrfValues>,
): Promise<PublicKeyCredential> => {
  const credential = (await navigator.credentials.get({
    publicKey: {
      challenge: randomBytes(32),
      rpId: rpId(),
      allowCredentials: credentialIds.map((id) => ({
        type: "public-key",
        id: copyBytes(base64UrlToBytes(id)),
      })),
      userVerification: "required",
      timeout: 60_000,
      extensions: { prf: { evalByCredential } } as PrfExtensionInputs as AuthenticationExtensionsClientInputs,
    },
  })) as PublicKeyCredential | null;
  if (!credential) throw new PasskeyError("cancelled", "No passkey was chosen.");
  return credential;
};

/**
 * Creates a PRF passkey and stores a wrap of `dek` for `boardId`. Rejects
 * when the authenticator has no PRF support instead of saving a passkey that
 * cannot unlock anything.
 */
export const addPasskeyWrap = async (
  boardId: string,
  dek: string,
  label: string,
): Promise<PrfWrapBlob> => {
  if (!passkeysAvailable()) {
    throw new PasskeyError("unsupported", "This browser does not support passkeys.");
  }
  const prfSalt = randomBytes(32);
  const prfSaltText = bytesToBase64Url(prfSalt);

  try {
    const created = (await navigator.credentials.create({
      publicKey: {
        rp: { id: rpId(), name: "pond" },
        user: { id: randomBytes(16), name: label, displayName: label },
        challenge: randomBytes(32),
        pubKeyCredParams: [
          { type: "public-key", alg: -7 },
          { type: "public-key", alg: -257 },
        ],
        authenticatorSelection: { residentKey: "preferred", userVerification: "required" },
        timeout: 60_000,
        extensions: { prf: { eval: { first: prfSalt } } } as PrfExtensionInputs as AuthenticationExtensionsClientInputs,
      },
    })) as PublicKeyCredential | null;
    if (!created) throw new PasskeyError("cancelled", "No passkey was created.");

    const credentialId = bytesToBase64Url(new Uint8Array(created.rawId));
    const extension = (created.getClientExtensionResults() as PrfExtensionOutputs).prf;
    if (!extension?.enabled && !extension?.results?.first) {
      throw new PasskeyError(
        "prf_unavailable",
        "This passkey cannot unlock ponds (no PRF support). Keep using the recovery code, or try another passkey provider.",
      );
    }

    // Some authenticators only return PRF results on assertion.
    let output = extension.results?.first;
    if (!output) {
      const asserted = await assert([credentialId], { [credentialId]: { first: prfSalt } });
      output = prfOutputOf(asserted);
    }
    if (!output) {
      throw new PasskeyError("prf_unavailable", "The passkey did not return a PRF result.");
    }

    const wrap = await wrapDekWithPrf(dek, output, boardId, { prfSalt: prfSaltText, credentialId });
    await putPondKeys([wrap]);
    return wrap;
  } catch (cause) {
    throw mapCeremonyError(cause);
  }
};

/** Whether the account pond has any passkey wraps to offer at unlock. */
export const hasPasskeyWraps = async (boardId: string): Promise<boolean> => {
  try {
    return (await findPrfWraps(boardId)).length > 0;
  } catch {
    return false;
  }
};

/**
 * Unlocks with any registered PRF passkey, seals the DEK on this device, and
 * returns it. The caller falls back to the recovery code on any error.
 */
export const unlockWithPasskey = async (localPondId: string, boardId: string): Promise<string> => {
  if (!passkeysAvailable()) {
    throw new PasskeyError("unsupported", "This browser does not support passkeys.");
  }
  const wraps = await findPrfWraps(boardId);
  if (!wraps.length) throw new PasskeyError("no_passkey", "No passkey can unlock this pond yet.");

  const byCredential: Record<string, PrfValues> = {};
  for (const wrap of wraps) {
    byCredential[wrap.credentialId] = { first: copyBytes(base64UrlToBytes(wrap.prfSalt)) };
  }

  let credential: PublicKeyCredential;
  try {
    credential = await assert(Object.keys(byCredential), byCredential);
  } catch (cause) {
    throw mapCeremonyError(cause);
  }

  const credentialId = bytesToBase64Url(new Uint8Array(credential.rawId));
  const wrap = wraps.find((item) => item.credentialId === credentialId);
  const output = prfOutputOf(credential);
  if (!wrap || !output) {
    throw new PasskeyError("prf_unavailable", "That passkey could not unlock this pond.");
  }

  let dek: string;
  try {
    dek = await unwrapDekWithPrf(wrap, output, boardId);
  } catch {
    throw new PasskeyError("unwrap_failed", "That passkey could not unlock this pond.");
  }
  await sealDek(localPondId, dek);
  return dek;
};
