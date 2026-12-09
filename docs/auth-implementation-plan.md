# Auth implementation plan

Status: account, extension, and key-wrap flows implemented; deploy pending. Pairs with `docs/auth-gaps.md`.

## Implemented

- Better Auth 1.7.29 with Google/GitHub/email, email verification, password reset, sessions, passkeys configured, Resend hooks.
- Migration runner + Better Auth schema + account-owned ponds/devices/quotas/deletion.
- One synced pond per account, legacy unowned ponds preserved, one-time claim path.
- Pond registry, local/synced scoped stores, stable IDs, merge/keep-separate.
- Local-only pond creation, web drop-link form, pond switcher, status states.
- Account pond creation, recovery-code display, device-key sealing, recovery unlock, session sync.
- Legacy sync preserved; sign-out no longer clears local pins.
- Recovery-code unlock verified end to end; merge into an existing account pond verified.
- Local first everywhere: signing in with no pond creates a local pond and offers the upgrade dialog; the extension saves to a device-only pond until it is connected.
- Legacy and device sync requests omit cookies, so a legacy board is never claimed implicitly.
- Extension account connect: one-time connect code plus recovery code, DEK sealed in the extension keyring, device-token sync, revoked state, "move local drops into the account pond", and disconnect (self-revoke). Pre-pond extension data is migrated without deleting anything.
- `GET /api/ponds/keys` accepts a board-scoped device token (read only); `GET/DELETE /api/devices/current`.
- Web settings: devices (connect code, list, revoke), explicit legacy claim, delete local copy, account export and delete.
- Passkey PRF wrap and unlock UI (feature-detected; the recovery code always remains).
- Dead `settings-view.tsx` / `setup-view.tsx` removed.

## Remaining

- Real-device PRF matrix (Safari 18+, iCloud Keychain and Google Password Manager synced passkeys) before promising passkey unlock everywhere.
- Passkey wrap listing/removal UI (wraps can be added, not yet revoked one by one).
- ECDH key handoff so the extension does not need the recovery code.
- Real OAuth/Resend credentials, production domain, and browser E2E coverage (web and extension).
- Render deploy remains paused.

## Research confirmed (2026-12-01)

- **Better Auth 1.7.29** is the current stable line. Pin `better-auth` and `@better-auth/passkey` to the stable release train; do not build against 1.8 beta APIs.
- Its built-in **SQLite adapter** accepts the existing `better-sqlite3` connection directly. No separate Kysely adapter package is required.
- Mount the handler at `apps/web/app/api/auth/[...all]/route.ts` with `toNextJsHandler(auth)`. Keep auth and sync handlers on the Node runtime.
- Use `auth.api.getSession({ headers })` at the server data boundary. Proxy/middleware is only an optimistic redirect, never the authorization boundary.
- Default tables: `user`, `session`, `account`, `verification`; the passkey plugin adds `passkey`.
- Better Auth can generate a schema with `npx auth generate`; review and apply it through this project’s migration process, not on every boot.
- All three login methods coexist. Google/GitHub need exact callback URLs. GitHub needs verified email access. Email/password needs verification/reset hooks and a mail provider.
- **Resend HTTPS API is the recommended first email provider for Render.** Render blocks SMTP ports; use an API. Start with a verified transactional subdomain and `RESEND_API_KEY` + `EMAIL_FROM`.
- Better Auth passkeys store public keys/metadata only. The passkey plugin does **not** provide a vault-key service. A custom envelope flow is required.
- **PRF is not guaranteed.** Chrome 116+ and Firefox 139+ desktop are documented (Firefox macOS 135–138 is not). Safari 18 claims PRF, but current compatibility data conflicts. Synced passkeys do not guarantee identical PRF output across providers/devices. This must be spiked on real devices.
- Disable implicit account linking (`accountLinking.disableImplicitLinking`) and offer explicit authenticated linking.
- Better Auth’s built-in rate limits default to in-memory storage. Use shared/SQLite storage for auth limits if the app restarts or scales.
- Render SQLite requires a paid persistent disk, one instance, and has no zero-downtime deploy.

## Locked decisions

- Sign in with **Google, GitHub, and email/password**. All three ship.
- **Local ponds** work without an account.
- **Sync requires an account.**
- **One synced pond per account**, shared across devices.
- On sign-in with a local pond, show a choice:
  - **Merge** local drops into the synced pond.
  - **Keep separate**: local drops stay local-only and the account pond stays remote.
- Encryption stays zero-knowledge: the server stores ciphertext and wrapped keys, never plaintext or unwrapped pond keys.
- Seamless key target: **passkey-wrapped pond key + recovery code**. The recovery code is the current sync-code concept.

## Key-model decision

| Model | UX | Privacy | Recovery |
| --- | --- | --- | --- |
| Sync code only | Manual code on each new device | Best | Code is the only recovery |
| Passkey/password-wrapped key | Sign in, then biometric/unlock; synced passkeys feel seamless | Strong; server holds only a wrapped key | Passkey + recovery code |
| Server-held key | Most seamless | Server can read everything | Account reset works |

Recommendation: **passkey-wrapped key with a recovery code**. It is the best balance of seamless cross-device UX and zero-knowledge. Keep server-held keys off the table unless the privacy model changes.

The envelope flow:

1. Generate a random 256-bit pond data-encryption key (DEK) in the browser.
2. Register a passkey with a PRF evaluation salt. HKDF-SHA-256 derives a wrapping key from the PRF output.
3. AES-GCM-wrap the DEK. Store the wrap salt, nonce, ciphertext, format version, and credential id server-side.
4. Add a recovery-code wrap of the same DEK; show it once.
5. Add more passkeys by adding more DEK wrappers, not by changing the DEK.
6. On unlock, assert the passkey with the same salt, derive, unwrap, and decrypt locally.

Password-wrapped keys are an optional additional wrapper for email/password accounts if passkey PRF is unreliable. Multiple wrappers of the same DEK are fine; a server-held plaintext key is not. A password reset must not silently destroy the pond key; force the recovery code or an unlocked session before changing the wrap.

PRF caveat: **do not promise “Google/GitHub login automatically unlocks the pond”** until the Safari and cross-device synced-passkey spike passes. If PRF is unavailable, the fallback is password wrapping for email accounts and recovery-code entry for social accounts.

## Target flows

### New user, no local pond

```
Landing -> DIVE IN -> Google / GitHub / email
  -> account created
  -> create synced pond
  -> create passkey (PRF) and show recovery code once
  -> sync enabled
```

### Returning user, new device

```
Sign in -> account pond detected
  -> passkey unlock (or recovery code)
  -> pull + decrypt
```

### Local-only user

```
DIVE IN -> create local pond
  -> no server board, sync off
  -> can save/read locally
  -> "Sync this pond" prompts sign-in
```

### Local pond + account already has a synced pond

```
Sign in -> detect local pond + remote pond
  -> [merge local drops] or [keep separate]
```

- **Merge:** decrypt local pins, re-encrypt with the account pond key, dedupe by canonical URL, upload, then mark local pins as merged. Do not delete without confirmation.
- **Keep separate:** leave local pins in their local pond. Account pond becomes the synced space. Provide a pond switcher/archive so the local pond is still reachable.
- **Later merge:** the local pond can be merged later from its settings.

## Architecture

### Auth

- Better Auth 1.7.x on Next 16 App Router, using the built-in SQLite adapter over the existing `better-sqlite3` connection.
- `better-auth`, `@better-auth/passkey`, `nextCookies()` last in the plugin list, `toNextJsHandler()`.
- SQLite via the existing connection, with a real migration runner. Use `npx auth generate` as input, not as a runtime migration.
- Web session: Better Auth HTTP-only, SameSite=Lax session cookie.
- Extension session: revocable account-scoped **device token**, not the web cookie. Better Auth’s bearer plugin is only a candidate after explicit binding/revocation design.
- All three providers configured together. Email/password includes verification and reset; Resend for mail.
- Disable implicit account linking; explicit linking only.
- Admin remains a separate shared-password gate until roles are added.
- Env: `BETTER_AUTH_URL`, `BETTER_AUTH_SECRET`, `GOOGLE_CLIENT_ID/SECRET`, `GITHUB_CLIENT_ID/SECRET`, `RESEND_API_KEY`, `EMAIL_FROM`, `WEBAUTHN_RP_ID`, `WEBAUTHN_ORIGIN`.

### Data model (confirmed shape)

**Keep `boards` as the pond row.** `boards.id` is already the HKDF salt, so renaming it or moving records to a new `ponds` table would force rebuilding `records`/`changes` and touching every query. Extend `boards` in place.

- `boards` gains `owner_user_id` (nullable for legacy, `UNIQUE` for one synced pond per account), `state`, `name`, `key_version`, `bytes_used`, `claimed_at`, `deleted_at`.
- `boards.auth_hash` becomes nullable legacy-only; use it only for the one-time claim path.
- Better Auth tables: `user`, `session`, `account`, `verification`, plus `passkey`.
- `pond_keys`: one row per wrap (passkey/recovery/password), `board_id`, `version`, `kdf`, `kdf_salt`, `wrap_alg`, `nonce`, `wrapped_key`, optional `prf_salt`/`credential_id`, revocation.
- `device_tokens`: board-scoped, hashed at rest, expiry/revocation.
- `device_connect_codes`: single-use, hashed, 10-minute TTL.
- `auth_audit`: sign-in, device connect, sync enable, claim, delete.
- `records` gains `size_bytes`; `changes` gains `created_at`; quota counter is maintained inside the push transaction.
- Migration runner: `schema_migrations` + `PRAGMA user_version`; vendor Better Auth’s generated DDL into the runner. Do not run `auth migrate` on boot.
- Deletion is explicit inside one transaction; no FK on records/changes because adding one requires rebuilding both tables.

### Principal resolution

- Web: Better Auth session from cookies.
- Extension: board-scoped `Authorization: Bearer <device token>`.
- Legacy: board `auth_hash` only for claiming an unowned board.
- `requireBoardAccess` must validate principal and board ownership on every sync route. Proxy is only an optimistic redirect.

### Client storage

- A pond registry in `localStorage`/extension storage: `{ activePondId, ponds: Pond[] }`, each local or synced.
- One Dexie database, pond-scoped store facade (`createPondStore(db, pondId)`), with `pondId` stamped on pins and compound URL index.
- Delete `ensureBoard`; it currently clears IndexedDB on board change.
- Local/synced DEKs are sealed with a non-extractable device key in a `keys` table; “remember this device” controls persistence.
- Merge uses target board id + canonical URL for stable IDs; newer `updatedAt` wins, tags union, tie local.

### Key wrapping

- DEK = 32 random bytes. Legacy `syncSecret` is already 32 bytes, so existing ciphertext needs no migration.
- Account auth must replace `authToken = sha256(syncSecret)` as the server credential. Keep the old derivation only for claiming legacy boards.
- Passkey PRF: HKDF-SHA-256 over PRF output with board id and domain-separated info -> AES-GCM wrap of DEK. Store salt/nonce/ciphertext only.
- Recovery code: 20 random bytes (160-bit), base32, 8 groups of 4 (32 characters); HKDF-SHA-256 (not Argon2id) wraps the DEK. 160 bits is ample for an offline recovery secret and much shorter to type than a 256-bit code. Argon2id only if a user-chosen passphrase is ever allowed.
- Never make a passkey the sole wrap. Recovery code is always created.
- Password reset restores authentication only; it never resets the pond key.
- Lost passkey + lost recovery code = unrecoverable; offer delete only, no escrow.

### Extension key handoff

The extension cannot perform WebAuthn for the web app’s RP ID. Two options:

1. **v1 recommendation:** connect via one-time device code; the extension asks for the recovery code once to unwrap the DEK locally. Simpler and no ECDH channel.
2. Later: web page unlocks the DEK and seals it to an ephemeral extension ECDH key during connect. Better UX, more work.

Do not ship a device token as the only protection for a sealed DEK handoff; bind any handoff to a short-lived ECDH key.

### Authorization

- Web sync: session cookie -> account -> board ownership.
- Extension sync: device token -> account -> board ownership.
- Legacy bearer board tokens only for unclaimed boards during migration.
- Board creation/claim requires a signed-in account.
- Delete pond/account removes boards, records, changes, wraps, devices, sessions.
- Quotas and rate limits per account and IP.

### Client state

Replace the single `identity` boolean with explicit pond state:

- `account: Account | null`
- `activePond: LocalPondId | SyncedPondId`
- `ponds: { local?: LocalPond; synced?: SyncedPond }`
- `syncState: "off" | "idle" | "syncing" | "error"`
- `unlockState: "locked" | "unlocked"`

Storage:

- Separate IndexedDB databases per pond, e.g. `pinboard-web:<pondId>`.
- A local pond has a local key and no server row.
- A synced pond has an account board id and a wrapped key.
- Never clear another pond when switching. Today `ensureBoard` clears pins on board change.

### Local capture surface

Local-only mode needs a capture path that does not require sync:

- Add a simple **drop a link** form to the web app for local and synced ponds (URL, optional title/note).
- The extension remains the rich capture path for synced ponds. If the extension captures while disconnected, it stores locally and offers merge after connecting.
- Without this, a local pond created in the web app cannot be filled, because the web app currently has no add-link form.

## Current behavior that must be replaced

These are the concrete destructive assumptions the implementation must remove:

- `packages/core/src/types.ts`: `BoardIdentity` requires `boardId`, `syncSecret`, `authToken`, `encryptionKey`, and `syncCode`. There is no local-only type.
- `packages/core/src/crypto.ts`: create always mints a sync-capable board; `authToken = sha256(syncSecret)`, coupling device auth to the encryption key.
- `packages/core/src/store.ts`: `ensureBoard()` clears all pins and meta when `boardId` changes. This is the central data-loss path.
- `packages/core/src/store.ts`: `makePin(capture, boardId?)` uses random UUIDs without a board id; local-to-synced merge will duplicate unless local IDs use a stable `pondId`.
- `apps/web/components/pinboard-app.tsx`: a pond is always sync-capable; auto-sync starts immediately; boot only reads a sync code; sign-out clears pins, meta, code, and reloads.
- `apps/web/components/landing-view.tsx`: provider/email handlers are unwired; create always calls the sync-capable create path.
- `apps/web`: **there is no web capture form.** Only the extension creates pins today. A web local pond is empty until a local bridge/import exists.
- `apps/extension`: settings are only `{ syncCode, webUrl }`; capture derives the board from the code and `ensureBoard` can wipe data on change; sync alarms run automatically.
- `apps/web/lib/server/db.ts`: open registration, bearer-only board auth, no accounts/ownership, no migrations.
- `packages/core/src/store.test.ts` explicitly asserts destructive board switching. Those tests must be inverted before the behavior changes.

## Safe implementation waves

### Wave 0 — freeze the contract (one owner, no behavior)

Create the shared types and API contracts first:

- `PondMode = "local" | "synced"`, `Pond`, `PondRegistry`, `PondState`.
- `SyncedPondIdentity` with optional sync fields; local ponds have no board/auth token.
- `Pin`/store API gains `pondId`.
- `linkPond` request/response (merge vs separate).
- Device-token and principal shapes.
- Auth session shape and error codes.
- `SyncClient` signatures with typed 401/403/revoked/minSeq errors.

Files: `packages/core/src/types.ts`, new `packages/core/src/ponds.ts`, `packages/core/src/index.ts`, plus a short contract note. Do not change runtime behavior yet.

### Wave 1 — parallel, disjoint ownership

- **Core store agent:** `packages/core/src/store.ts`, merge/link module, `store.test.ts`. Add pond scoping, stable local IDs, non-destructive link, merge-by-URL, keep-separate; delete `ensureBoard` clearing.
- **Server auth agent:** `apps/web/lib/server/db.ts` → split migrations/auth/board DB helpers; `lib/server/auth.ts`, `principal.ts`, `app/api/auth/*`, `app/api/boards/*`, devices/ponds/account routes, `db.test.ts`, `proxy.ts`. Add Better Auth, account ownership, one pond/account, claim, device tokens, deletion.
- **Web UI agent:** `landing-view.tsx`, `profile-view.tsx`, `profile-settings.tsx`, new merge dialog/switcher, using the frozen prop contract. Do not touch `pinboard-app.tsx`.

### Wave 2 — integration

- **Web identity agent:** `pinboard-app.tsx`, `lib/client/storage.ts`, session/auth client, pond registry, unlock/keyring. Owns the central orchestrator exclusively.
- **Extension agent:** settings/sync/capture/background/popup. Account/device connect, local mode, non-destructive migration.

### Wave 3 — docs, deletion, QA

- Account deletion/export, quotas, audit, E2E, docs/PRIVACY/testing, dead `settings-view.tsx`/`setup-view.tsx` cleanup.

Never parallelize:

- Two agents in `pinboard-app.tsx`.
- Two agents in `db.ts` or the board/records routes.
- Two agents in `settings.ts`/extension.
- Any core behavior change before `types.ts` is frozen.

## Workstreams

### 0. Decisions and credentials

- Create Google OAuth app; callback `https://<host>/api/auth/callback/google`.
- Create GitHub OAuth app; callback `https://<host>/api/auth/callback/github`.
- Choose **Resend** first; verify a transactional sending domain and set `RESEND_API_KEY`, `EMAIL_FROM`.
- Add local dev behavior for verification/reset links (log to console) until Resend is configured.
- Run the passkey PRF spike on Chrome desktop, Firefox desktop, Safari 18+, and synced passkeys from iCloud Keychain and Google Password Manager. Test `navigator.credentials.create()` and `get()` extension results, not just passkey login.
- Decide the fallback before promising automatic unlock: password wrap for email accounts + recovery code for social accounts.

Acceptance: Google/GitHub/Resend credentials available; PRF matrix recorded; fallback decided; Better Auth schema spike passes.

### 1. Auth foundation

- Install `better-auth@1.7.x` and `@better-auth/passkey@1.7.x`; pin exact versions.
- Pass the existing `better-sqlite3` connection to Better Auth’s SQLite adapter.
- Generate Better Auth schema with the CLI, review it, and add it to the project migration runner.
- Add `apps/web/app/api/auth/[...all]/route.ts` with `toNextJsHandler(auth)`; `runtime = "nodejs"`.
- Add `nextCookies()` last in the plugin list; `auth.api.getSession({ headers })` in server code.
- Wire Google, GitHub, email/password, verification, reset, and exact trusted origins.
- Disable implicit account linking; add explicit authenticated linking later.
- Wire the restored login screen; remove dead “not connected” paths once live.
- Add auth rate limits (shared SQLite/in-memory fallback), Origin/Fetch-Metadata checks, and safe errors.
- Add auth env to `.env.example` and `render.yaml`.

Files: `apps/web/lib/server/db.ts`, new `apps/web/lib/server/auth.ts`, `apps/web/app/api/auth/[...all]/route.ts`, `landing-view.tsx`, `pinboard-app.tsx`, `render.yaml`, `.env.example`.

Acceptance: all three providers work locally; verification/reset emails deliver via Resend; session persists; sign-out works; auth routes are dynamic/no-store.

### 2. Account-owned ponds and API authorization

- Add `account_id`, constraints, and claim/ownership checks.
- Create/claim pond endpoints.
- Require session or device token on sync; keep legacy bearer migration only for unclaimed boards.
- Add account/device deletion and export.
- Add quotas and per-account rate limits.
- Update admin/ops views later to use account roles.

Acceptance: a user cannot read or write another account’s pond; one account has at most one synced pond; legacy boards can be claimed.

### 3. Local-only mode and merge/keep-separate

- Add local pond creation with no registration and sync off.
- Add separate local/synced pond stores and safe switching.
- Add the merge/keep-separate choice after sign-in.
- Add merge logic: decrypt, re-encrypt with account key, dedupe, upload.
- Add sign-out semantics: clear session and synced cache; keep local-only drops; warn before clearing.
- Add pond switcher/archive for a kept-separate local pond.

Acceptance: local pond works offline; sync never starts before an account; merge is lossless/idempotent; keep-separate remains reachable; sign-out does not delete local data.

### 4. Key wrapping and recovery

- Generate a random 256-bit pond DEK on synced pond creation.
- Passkey registration with the PRF extension and a per-credential random salt; HKDF-SHA-256 derives the KEK; AES-GCM wraps the DEK.
- Store `credentialID`, salt, nonce, ciphertext, and wrap version server-side. Never store the PRF output or DEK.
- Recovery code creation and one-time display; wrap a second copy of the DEK with a recovery-derived key.
- Optional password wrap for email/password accounts if the PRF fallback needs it.
- Unlock on new device via passkey assertion or recovery code; re-wrap when adding/removing credentials.
- Password reset restores authentication only. It must not silently reset the DEK; require an unlocked session or the recovery code.
- Add a “lost passkey/recovery code” state with explicit consequences and no fake recovery.
- Add envelope-format versioning and test vectors.

Acceptance: no plaintext key reaches the server; a new device unlocks with passkey or recovery code; password reset cannot silently strand the pond; PRF failure degrades to the chosen fallback.

### 5. Extension account connection

- Add a device-connect flow (one-time code or extension OAuth).
- Store a revocable device token; never the web session cookie.
- Sync API accepts device tokens for owned boards.
- Add connection status, sync disabled state, reconnect, sign-out.
- Migrate sync-code settings; offer merge/keep-separate for local extension captures.
- Make board switching non-destructive.

Acceptance: extension connects without copying a sync code; revoking a device stops sync; local captures survive a failed connection.

### 6. Lifecycle, security, and operations

- Account deletion, pond deletion, export, device revocation, session revocation.
- Email verification/reset hardening, OAuth state/PKCE, CSRF, login rate limits.
- Audit events; admin roles or a separately managed admin identity.
- Tests: auth, ownership, merge, key wrap/unlock, extension token, deletion.
- Backups/retention for SQLite and the change log.

Acceptance: deletion is complete; security tests pass; no cross-account leakage; audits are possible.

### 7. Deploy

- Render env: `BETTER_AUTH_URL`, `BETTER_AUTH_SECRET`, `GOOGLE_CLIENT_ID/SECRET`, `GITHUB_CLIENT_ID/SECRET`, `RESEND_API_KEY`, `EMAIL_FROM`, `WEBAUTHN_RP_ID`, `WEBAUTHN_ORIGIN`, admin creds, `DATABASE_PATH`.
- OAuth callback URLs and Resend domain/DNS for the production URL.
- `trustedOrigins` for web + extension; device-token flow; no production localhost.
- Build extension with `WXT_PUBLIC_WEB_URL` after the Render URL exists.
- Store packaging/E2E and a web capture fallback.
- Backups, monitoring, and a rollback plan.
- Render persistent disk, single instance, no zero-downtime deploys.

Acceptance: production login, sync, deletion, and extension connect work against Render; no secrets in the repo; auth callbacks/WebAuthn RP ID match the domain.

## Parallelization

Safe parallel work:

- **Auth backend** (schema, sessions, providers) and **passkey/PRF crypto spike**.
- **Extension device flow** after the device-token API contract is fixed.
- **Docs, env templates, and tests** can run alongside implementation.

Must be sequential:

- Schema/migrations before API authorization.
- Auth/session contract before client account state.
- Account pond contract before merge/keep-separate UI.
- Key-wrap contract before local-to-account merge.
- `pinboard-app.tsx` is the main conflict hotspot; one owner at a time.

## Subagent assignments

Completed research/planning:

- **Researcher:** Better Auth 1.7.x + SQLite + Google/GitHub/email + passkey PRF + Resend + Render.
- **Planner:** schema, API, client state, file-level sequence and risks.
- **Explore:** every identity/sync/local-data touchpoint, destructive paths, and conflict map.

Implementation owners:

| Wave | Agent | Owns | Depends on |
| --- | --- | --- | --- |
| 0 | Contract agent | `packages/core/src/types.ts`, new pond-state contract, `index.ts` | nothing |
| 1 | Core store agent | `store.ts`, merge/link module, `store.test.ts` | Wave 0 |
| 1 | Server auth agent | `db.ts` split, migrations, auth, principal, board/records routes, devices | Wave 0; Better Auth spike |
| 1 | Web UI agent | `landing-view.tsx`, `profile-*`, merge dialog/switcher | Wave 0 prop contract |
| 2 | Web identity agent | `pinboard-app.tsx` exclusively, client session/pond registry/keyring | Waves 0–1 |
| 2 | Key agent | `packages/core/src/keywrap.ts`, passkey PRF, recovery wrappers, unlock tests | Wave 0; PRF spike |
| 2 | Extension agent | extension settings/sync/capture/background/popup/account | Wave 0 + device API contract |
| 3 | QA agent | auth E2E, ownership, deletion, merge, key recovery, extension revocation | all |
| 3 | Docs agent | README, PRIVACY, testing, preview/admin non-runtime copy | all |

Rules:

- Wave 0 is one owner. Freeze the types before any behavior edits.
- `pinboard-app.tsx` has exactly one owner.
- `db.ts` and the board/records routes have exactly one owner.
- The extension has exactly one owner.
- The key agent does not edit `pinboard-app.tsx`; the web identity agent calls its public API.
- Do not start Wave 1 UI work until the prop contract is written down.

## Defaults to confirm

These are the recommended defaults; implementation can start on them unless overridden.

1. **Passkey is key-unlock only**, not a fourth login method. Google/GitHub/email remain the login methods.
2. **Existing sync-code ponds:** one can be claimed into the account; other codes remain local-only archives/legacy claimable boards.
3. **Merge conflict:** newer `updatedAt` wins, tags union, tie goes to the local side. Keep merge idempotent.
4. **Extension v1:** device-token connect + recovery-code entry to unwrap the DEK. ECDH sealed-key handoff comes later.
5. **Remember this device:** on by default for personal devices, with a “forget on sign-out” option. Sign-out never touches local-only ponds.
6. **Recovery code:** 20 random bytes (160-bit), base32, grouped 8×4 (32 characters); download/copy and forced acknowledgement.
7. **Lost passkey + lost recovery code:** unrecoverable; offer only delete, no escrow.
8. **Quotas:** 20,000 records/pond, 200 MB/pond, 512 KB/record, 5 local ponds. Adjust after real usage.
9. **Email verification:** require it for email/password before enabling sync; Google/GitHub verified-email accounts are already verified.
10. **Account deletion:** immediate and irreversible; local ponds untouched; ciphertext export offered first.

Still external:

- Google/GitHub OAuth credentials.
- Resend API key + verified sending domain.
- Production domain / WebAuthn RP ID.
- Real-device PRF spike results (Safari and synced passkeys especially).
- Whether local capture is web form first, extension first, or both. Recommendation: web form first so local mode works without the extension.

## Recommended first milestone

Ship a vertical slice, not the whole auth surface:

1. Better Auth session + Google/GitHub/email login.
2. One account-owned pond.
3. Local pond creation with sync off.
4. Merge or keep-separate choice.
5. Recovery-code key wrap.

Passkey wrapping and the extension device flow can follow once the account/ownership contract is stable.
