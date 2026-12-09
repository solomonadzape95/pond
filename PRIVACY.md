# pond privacy

The pond is a personal, local-first collection of drops.

## What the extension reads

When you explicitly save a page, the extension reads:

- the page URL and title
- meta description and Open Graph metadata
- the favicon URL and Open Graph image URL
- text you selected, if any
- a note you type

It does not run a persistent content script, read pages in the background, or track browsing history.

## What leaves the device

Local ponds never leave the device. When you sync a pond, drops are encrypted on-device with the pond key. The sync server receives:

- the pond id
- your account (email, name, sign-in method) and connected device labels
- the pond key wrapped by your recovery code or passkeys (never the key itself)
- encrypted drop blobs
- per-record timestamps and a deleted flag

The server cannot read titles, URLs, tags, notes, or embeddings.

## What is not collected

No analytics, advertising identifiers, telemetry, or third-party tracking. No data is sold or shared.

## Storage

- The dashboard uses IndexedDB for the local cache.
- The extension uses IndexedDB and `browser.storage.local` for its settings.
- The sync server uses SQLite for encrypted records.
- The pond key is sealed on each device with a non-extractable local key. The recovery code is shown once and is not stored.
- The extension stores a revocable device token in `browser.storage.local`.

## Deleting data

Use profile → settings → data → delete local copy to remove a pond from one browser. Use settings → account → delete account to remove your account, synced pond, history, wrapped keys, and devices from the server. Disconnecting the extension revokes its device token; its cached drops stay until you remove the extension.
