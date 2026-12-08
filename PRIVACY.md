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

Drops are encrypted on-device with a key derived from your sync code. The sync server receives:

- the pond id
- a hash of the auth token
- encrypted drop blobs
- per-record timestamps and a deleted flag

The server cannot read titles, URLs, tags, notes, or embeddings.

## What is not collected

No analytics, advertising identifiers, telemetry, or third-party tracking. No data is sold or shared.

## Storage

- The dashboard uses IndexedDB for the local cache.
- The extension uses IndexedDB and `browser.storage.local` for its settings.
- The sync server uses SQLite for encrypted records.
- The sync code is stored locally. It is the only decryption key.

## Deleting data

Disconnect a browser from settings to delete its local cache. Delete the server database or pond records to remove the encrypted server copy.
