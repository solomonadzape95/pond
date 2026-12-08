# Pond contract (Wave 0)

Status: frozen for Wave 1. Additive types and pure registry helpers only. The one behavior change from the first draft is archive-to-empty: archiving the last pond clears `activePondId`.

## Two identity layers

- `Pond` is the device-side registry entry. `Pond.id` is the stable local/DB scope and must never change when a pond is linked. It is not a server board id.
- `BoardIdentity` remains the legacy sync-capable identity (`boardId`, `syncSecret`, `authToken`, `encryptionKey`, `syncCode`). It is unchanged and still used by the current sync client.

```ts
type PondMode = "local" | "synced";

type PondLink =
  | { mode: "local" }
  | { mode: "synced"; boardId: string; ownerUserId?: string };

type Pond = {
  id: string;
  name: string;
  createdAt: number;
  link: PondLink;
  archivedAt?: number;
};

type PondRegistry = {
  version: 1;
  activePondId: string;
  ponds: Pond[];
};

type PondStatus = "local" | "locked" | "ready" | "syncing" | "offline" | "error";
type PondMergeChoice = "merge" | "separate";
```

A synced pond's `link.boardId` is the server board id (the existing HKDF salt). `ownerUserId` is absent for legacy boards that have not been claimed. `Pin.pondId` is optional so old stored pins remain valid; new writes should stamp it.

## Local vs synced

| | Local | Synced |
| --- | --- | --- |
| Link | `{ mode: "local" }` | `{ mode: "synced", boardId, ownerUserId? }` |
| Server row | none | `boards` row |
| Sync | off | requires an account session (web) or device token (extension) |
| Key | device-local DEK | DEK wrapped by passkey/recovery code |
| Sign-out | unchanged | session and synced cache cleared |

`PondStatus` is runtime/UI state, not registry state, and is the canonical name. A local pond is normally `local`; a synced pond moves through `locked`, `ready`, `syncing`, `offline`, and `error` as it unlocks and syncs. Signing out must never delete local ponds.

Wrapped keys are server-side only. `Pond` carries no key metadata.

## Linking a local pond

`Pond.id` is stable across every link path. Only `Pond.link` changes.

- **Upgrade in place** (the account has no synced pond): keep the same `Pond`, set `link = { mode: "synced", boardId }`, and sync with the local DEK plus the new board id. Local pins are plaintext locally, so no pin re-encryption is needed; encryption happens in the sync payload with the DEK and board id.
- **Merge** into an existing synced pond: use the existing synced `Pond` entry, merge drops into it, and archive the local pond after confirmation. The local `Pond.id` is not rewritten.
- **Keep separate**: leave the local pond local and reachable, and make the account pond active. The local pond can be merged later.

The link contract is transport-agnostic; routes and merge transport are not frozen here.

```ts
type LinkPondRequest =
  | { localPondId: string; choice: "upgrade" }
  | { localPondId: string; choice: PondMergeChoice; targetPondId: string };

type LinkPondResult = {
  activePondId: string;
  boardId: string;
  archivedPondId?: string;
  merged: number;
  skipped: number;
};
```

`targetPondId` is the existing synced `Pond.id` in the registry, not a board id; the client must materialize the account pond as a `Pond` entry before issuing merge/separate. `LinkPondResult.activePondId` equals `localPondId` for an upgrade and the target synced pond for merge/separate. `archivedPondId` is set only for a confirmed merge. `merged`/`skipped` report merge counts and are `0` for upgrade/separate.

## Merge vs separate

When a signed-in user has a local pond and the account already has a synced pond:

- **merge** — decrypt local pins, re-encrypt with the account pond key, dedupe by canonical URL, upload. Newer `updatedAt` wins, tags union, ties go to local. Must be idempotent and must not delete local pins without confirmation.
- **separate** — keep the local pond local and reachable, and make the account pond active. The local pond can be merged later.

## Sync code is key material, not an account credential

Target model. The current code still derives the board bearer token from the sync code and uses it on every sync request; Wave 1 replaces that with account sessions/device tokens.

- The sync code (`pinboard://<boardId>.<syncSecret>`) is encryption/recovery material. It derives the pond key and, for legacy boards, the bearer `authToken`.
- Account identity comes from the auth session cookie or a revocable device token. Signing in proves who you are; it does not derive or reveal the pond key.
- New devices unlock with the passkey wrapper or the recovery code. The recovery code is the sync-code concept under the account model.
- The server stores ciphertext and wrapped keys only. Never send the sync secret, recovery code, DEK, or PRF output to the server.
- The legacy `BoardIdentity.authToken` is only for claiming an unclaimed board. It must not become the account credential.
- A password reset restores authentication only; it must not reset the pond key.

## Sync errors

```ts
type SyncErrorCode =
  | "unauthorized"
  | "forbidden"
  | "revoked"
  | "min-seq"
  | "network"
  | "unknown";

type SyncError = {
  code: SyncErrorCode;
  message: string;
  retryable?: boolean;
};
```

`unauthorized` means sign in; `forbidden` means the principal does not own the board; `revoked` means the device token was revoked; `min-seq` means the local cursor is ahead and the client must pull from the server's sequence; `network` and retryable `unknown` errors can be retried with backoff.

## Device tokens

Server auth tables stay out of core. The only client-facing shape is a summary:

```ts
type DeviceTokenSummary = {
  id: string;
  label: string;
  lastSeenAt?: number;
  expiresAt?: number;
  revokedAt?: number;
};
```

It never carries the token secret, its hash, or account/board tables. Better Auth owns auth sessions and error types; core does not define them.

## Registry storage

`packages/core/src/ponds.ts` defines the adapter and helpers; core has no IndexedDB/Dexie dependency for the registry.

```ts
type PondStorage = {
  read: () => Promise<PondRegistry | null>;
  write: (registry: PondRegistry) => Promise<void>;
};
```

- `emptyRegistry()` returns `{ version: 1, activePondId: "", ponds: [] }`. `""` is the only "no active pond" sentinel.
- `loadRegistry(storage)` returns `null` when nothing is stored and throws on an unsupported version.
- `ensureFirstPond(storage, pond)` writes `pond` only when no ponds exist; an existing registry is returned untouched.
- `setActivePond(registry, pondId)` throws for unknown or archived ponds.
- `activePond(registry)` returns the active pond only when it exists and is not archived.
- `archivePond(registry, pondId, now?)` is idempotent. Archiving the active pond activates the first remaining pond; if every pond is archived, `activePondId` becomes `""`.
- `unarchivePond(registry, pondId, now?)` clears `archivedAt` and activates the pond only when no pond is active. `now` is accepted for parity with `archivePond` and is not persisted.

Storage belongs to each surface: the web app can use `localStorage`, the extension its storage API. Local pond data uses a per-pond database (`pinboard-web:<pondId>`); never clear another pond when switching.

## Deferred to later waves

- Merge/link HTTP routes and the merge transport.
- Separate `syncState` and `unlockState` fields if `PondStatus` proves too coarse.
- Quotas (5 local ponds) and registry migration beyond version 1.
- Auth session/error types (Better Auth owns them).
- Device-token issuance and revocation routes.
