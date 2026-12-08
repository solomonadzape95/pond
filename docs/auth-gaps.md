# Auth gaps: local ponds, accounts, and sync

## Target model

- **Local pond:** usable without an account. Data lives in the browser/extension.
- **Account:** sign in with Google/GitHub/email. Required to turn on sync.
- **Synced pond:** an account owns the pond; encrypted records sync through the server.
- **Encryption:** the sync code remains the key, or the account stores a wrapped copy of it. Sign-in alone does not decrypt anything.

## Current state

- The login screen is restored in `apps/web/components/landing-view.tsx`, but its provider/email handlers are not connected.
- There are no user accounts, sessions, OAuth clients, or email delivery.
- A pond identity is created as a sync-capable board immediately. There is no local-only vs synced state.
- The server identifies a board by a client-generated board id and a bearer auth hash. Registration is open.
- The sync API verifies a board bearer token; it has no concept of an account or ownership.
- The extension stores a sync code and automatically syncs. It has no account connection flow.
- Signing out clears the local cache and sync code. There is no account-level sign-out or device management.
- Admin uses a separate shared password, not an account role.
- The rate limiter is in-memory and per instance. It is abuse protection, not an auth system.

## Gaps to close

### 1. Auth backend

- Add an auth library or service. Better Auth is the leading candidate; it needs a SQLite adapter, schema migrations, and its own env/secrets.
- Add users, identities/accounts, sessions, verification tokens, and password-reset tokens.
- Choose providers and obtain credentials:
  - Google OAuth client ID/secret and callback URLs.
  - GitHub OAuth client ID/secret and callback URLs.
  - Email provider, verified sending domain, and templates for verification/reset.
- Add secure session cookies for the web app and a device-token/session strategy for the extension.
- Add login rate limits, CSRF protection, OAuth state/PKCE, and account-enumeration-safe errors.

### 2. Ownership and API authorization

- Add `account_id`/membership to boards. Today `boards` has only `id`, `auth_hash`, and `created_at`.
- Require an account session (or a scoped device token) to create a synced board and push/pull records.
- Decide whether one account can own multiple ponds and whether ponds can be shared.
- Keep the current bearer token as a device credential only, or replace it with account-scoped tokens.
- Add account deletion/data deletion paths. The current server has no board-delete endpoint and the change log is append-only.

### 3. Local-only mode

- Split “create a pond” into:
  - **Create local pond:** no server registration, no sync, local persistence only.
  - **Enable sync:** requires sign-in and links the local pond to the account.
- Add an explicit sync state machine: `local`, `linked`, `syncing`, `offline`, `error`.
- Decide what happens to local drops on sign-in:
  - Merge into the account’s synced pond.
  - Offer a choice between merging and creating a new synced pond.
  - Never silently discard local data.
- Decide what sign-out does to local data. Current behavior clears it.

### 4. Key management and recovery

Sign-in proves account identity. It does not derive the pond encryption key.

Options:

1. **Keep the sync code as the encryption/recovery key.** The account gates sync; a new device signs in and enters the sync code. Lowest implementation cost.
2. **Wrap the sync secret with a passkey or password-derived key.** Store the wrapped secret server-side. Sign-in plus the passkey unlocks it. Better UX, more crypto and recovery work.
3. **Server-side keys.** The server can read content. This breaks the current zero-knowledge model.

Recommendation: ship accounts with option 1 first, then add option 2 if recovery friction is too high. Do not silently fall back to option 3.

Open questions:
- Does the account own the key, or does the pond key remain portable between accounts?
- What is the recovery story if the user loses both the sync code and the passkey?
- How do we migrate existing bearer-token boards into accounts?

### 5. Extension auth

- Replace the sync-code-only settings flow with an account connect flow.
- The extension cannot rely on the web app’s cookies. Use an OAuth/device flow or a one-time connect token issued by the web app.
- Store a revocable device token separately from the sync code/key.
- Add connection status, “sync disabled” state, reconnect, and sign-out.
- Migrate existing extension settings without losing local drops.
- Make board switching non-destructive. Today a changed sync code can clear local pins before the user notices.

### 6. UI and product states

- Login screen: providers, email/password, forgot-password, create-local-pond, and “use sync code” paths.
- Local mode: clear “saved on this device only” indicator and a “sync requires an account” upgrade action.
- Linked mode: account menu, sign-out, device list, sync status.
- First run: choose local vs account without making local feel like a dead end.
- Error states for provider setup, email verification, expired sessions, and revoked devices.

### 7. Database and migration work

- Add a real migration system. The current schema is created with `CREATE TABLE IF NOT EXISTS`, which cannot evolve safely.
- Add account/session/membership tables.
- Add a claim/migration path for existing boards and sync codes.
- Add indexes for account-scoped pulls and cleanup.
- Decide retention for the append-only `changes` table and how account deletion removes history.

### 8. Security and operations

- Password hashing (Argon2id) if email/password is enabled.
- Email verification and reset-token expiry/one-time use.
- Login attempt limits and lockout/backoff policy.
- Session rotation/revocation and secure cookie settings.
- Account enumeration protection.
- Audit logging for sign-in, device connect, sync enable, and account deletion.
- Admin roles or a separately managed admin identity instead of a shared password.
- Render secrets, OAuth callback URLs, email domain verification, and CORS for extension origins.
- Auth E2E tests covering new account, local upgrade, logout, token revocation, and multi-device sync.

## Recommended sequence

1. **Decide the key model.** Recommendation: account gates sync; sync code stays the encryption/recovery key.
2. **Add auth backend + schema/migrations.** Google/GitHub first or email/password first, but finish one path end to end.
3. **Add account-owned boards and API authorization.** Keep a scoped device token for the extension.
4. **Add local-only pond state and the upgrade flow.** Nothing should sync before an account is linked.
5. **Connect the extension to the account/device flow.**
6. **Add recovery, deletion, quotas, and security tests.**
7. **Deploy with auth env and production OAuth/email callback URLs.**

## Acceptance criteria

- A user can create a local pond and save drops without an account.
- Sync stays off until the user signs in and explicitly enables it.
- Signing in on a second device restores the encrypted pond after the key/recovery step.
- Signing out does not silently delete local drops.
- A revoked device cannot push or pull.
- Account deletion removes the account, boards, current records, and retained change history.
- OAuth/email flows, session expiry, rate limits, and error states work in production.
