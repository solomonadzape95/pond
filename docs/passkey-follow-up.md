# Passkey / PRF follow-up

Status: implemented in `apps/web/lib/client/passkey-wrap.ts` (add a passkey
from settings → sync; unlock from the unlock dialog). The flows below describe
what it does. Still open: the real-device PRF matrix and per-passkey removal UI.
These key-wrapping credentials are separate from Better Auth sign-in passkeys.

## What already exists

- `packages/core/src/keywrap.ts`
  - `wrapDekWithPrf(dek, prfOutput, boardId, { prfSalt, credentialId })`
  - `unwrapDekWithPrf(blob, prfOutput, boardId)`
  - `findPrfWraps(boardId)` in `apps/web/lib/client/pond-flow.ts` returns active
    `PrfWrapBlob`s newest first, excluding recovery and revoked rows.
- `putPondKeys` / `listPondKeys` store and read opaque wrap envelopes only.
- The recovery wrap is always created, so a passkey failure never strands a
  pond that still has its code.

## Registration flow

1. Create/reuse the account pond and DEK (`createPondKey` currently owns DEK
   creation; passkey registration should wrap the same DEK, not mint a new one).
2. Generate a 32-byte `prfSalt` and encode it as base64url. The salt is
   per-credential and must be reused for every assertion.
3. Call `navigator.credentials.create()` with the `prf` extension and the salt
   (for example `prf: { eval: { first: prfSaltBytes } }`).
4. Read the PRF result from `getClientExtensionResults().prf.results.first`.
   Reject the flow if the extension is unavailable; do not silently fall back
   to a passkey without a PRF wrap.
5. `wrapDekWithPrf(dek, prfOutput, boardId, { prfSalt, credentialId })`, then
   `putPondKeys([prfWrap])`.
6. Keep the recovery wrap in place. Multiple passkeys add wraps; they never
   replace the DEK.

## Unlock flow (new device or re-unlock)

1. `findPrfWraps(boardId)`.
2. Assert with `allowCredentials` limited to the wraps' `credentialId`s and
   supply the matching `prfSalt` for each credential. PRF outputs are
   credential-specific, so one salt cannot key every passkey.
3. Select the wrap whose `credentialId` matches the assertion, then
   `unwrapDekWithPrf(blob, prfOutput, boardId)`.
4. `sealDek(localPondId, dek)` and use the DEK for sync.
5. On missing PRF, a deleted passkey, or an unwrap failure, offer the recovery
   code path (`unlockWithRecovery`).

Never send the PRF output, DEK, or recovery code to the server. The server only
sees `WrapBlob` fields and credential metadata.

## Constraints to preserve

- PRF is not guaranteed. Chrome 116+ and Firefox 139+ desktop are documented;
  Safari 18 and synced passkeys need real-device results before the UI promises
  "sign in and unlock automatically".
- The fallback is recovery code for all accounts, plus an optional
  password-derived wrap for email/password accounts if PRF coverage is too thin.
- A password reset restores authentication only; it must not reset or rewrap the
  pond key.
- Losing every passkey and the recovery code is unrecoverable. Offer deletion,
  not escrow.

## Follow-up work

- Add a WebAuthn wrapper module and feature detection for the PRF extension.
- Add a passkey registration/unlock test with a mocked credential result, plus
  a real-device PRF spike matrix.
- Decide whether to expose key ids in `findPrfWraps` results for revoking or
  replacing a single passkey wrap (the current helper returns blobs only).
- Add UI states for "PRF unavailable", "passkey not found", and
  "recovery code required", with no plaintext key in storage.
