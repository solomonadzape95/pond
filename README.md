# pond.

A private pond for the drops you want to keep.

![the pond dashboard](./docs/the-wall.png)

Drop a page with one click. The pond reads the page, writes tags, embeds the content, and finds related drops by shared tags and meaning. The same encrypted pond is available from every browser.

## What is in the repo

```
apps/web          Next.js pond + encrypted sync API
apps/extension    WXT browser extension (Chrome, Edge, Firefox; Safari needs the Apple converter)
packages/core     shared types, crypto, tags, embeddings, search, graph, sync
```

The extension and the dashboard share `@pinboard/core`.
The server never receives plaintext drops. It stores encrypted records keyed by a pond id.

Design preview: `/preview` (noindex).

## How it works

1. The extension reads the active page only after you click save: URL, title, meta description, OG image, favicon, and any selected text.
2. It creates a drop locally, writes it to IndexedDB, and auto-tags it. Ponds are local first: with no account connected, drops stay on the device and nothing is sent anywhere.
3. When you choose to sync, the drop is encrypted on-device with the pond key (a random 256-bit DEK).
4. The ciphertext is pushed to the sync API.
5. Another browser signs in, unlocks the pond key with a passkey or the recovery code, pulls the ciphertext, and decrypts it locally.
6. The dashboard searches titles/tags/notes with MiniSearch and searches meaning with embeddings. Related drops connect by shared tags and nearby embeddings.

The server stores ciphertext and wrapped copies of the pond key: one wrapped with the recovery code (shown once) and one per passkey. It never sees the unwrapped key, the recovery code, or passkey PRF output. Older ponds that use a `pinboard://<boardId>.<syncSecret>` sync code still work and can be moved into an account from settings.

## Run locally

```bash
pnpm install

# terminal 1
pnpm dev:web

# terminal 2
pnpm dev:extension
```

Open `http://localhost:3000` and dive in. You get a local pond; sign in and choose "sync this pond" when you want it on other devices.

For the extension:

1. Build it with `pnpm --filter @pinboard/extension build` (or run the dev server).
2. Open `chrome://extensions`, enable Developer mode, and load `.output/chrome-mv3` (or the dev build WXT prints).
3. In the web app, open profile → settings → devices → connect the extension, and copy the connect code.
4. In the extension popup → settings, set the dashboard URL to `http://localhost:3000`, paste the connect code and your recovery code, and connect. Until then, drops stay in the extension's local pond.
5. Drop a page. Open the dashboard and watch it arrive.

## Production

The web app uses SQLite through `better-sqlite3`. For a personal deployment, run it on a host with a persistent disk. `render.yaml` is included:

- web service builds the Next app
- persistent disk at `/data`
- `DATABASE_PATH=/data/the wall.db`
- health check at `/api/health`

Set `CORS_ORIGIN` to your extension origin if you want to tighten CORS. The default is `*` because auth is bearer-token based.

The `/admin` route is a sample dashboard gated by a shared password. Set `ADMIN_PASSWORD` before starting the web app, and optionally set `ADMIN_SESSION_SECRET` for cookie signing. If `ADMIN_PASSWORD` is unset, the admin route stays locked.

Then build the extension with your public URL as the default dashboard URL:

```bash
WXT_PUBLIC_WEB_URL=https://your-dashboard.example pnpm --filter @pinboard/extension build
```

You can still override it in the extension settings after install.

## Current implementation notes

- **Auto tags** are heuristic + taxonomy based, not an LLM. The registry lives in `packages/core/src/tags.ts`. It handles the common cases (`dark.design` → `dark mode`, `web design`, `inspiration`) without sending page data anywhere.
- **Embeddings** start as a fast local word matcher (`hash-v1`). With **smart search** turned on (the app asks once; settings → data), the web app downloads MiniLM-L6-v2 (about 20 MB compressed, served from this site, cached by the browser) and runs it in a Web Worker. Drops are re-embedded in the background and get KeyBERT-style tags; the new vectors sync encrypted, so other devices never recompute them. Nothing leaves the browser. `scripts/fetch-model.mjs` fetches the model into `public/` before dev and build.
- **Search** uses MiniSearch for keyword recall, cosine similarity for semantic recall, and reciprocal rank fusion.
- **Related drops** use shared tags and k-nearest embedding neighbours. The old Sigma graph view has been removed from the app; the core helpers remain.
- **Sync** uses a server sequence cursor (`changes.seq`) so clock skew cannot silently skip records. Local state is pond-scoped: switching ponds or sync codes never clears another pond.
- **Drop IDs** are deterministic from `boardId + canonical URL`, so the same URL captured on two devices converges instead of duplicating.
- **Delete** is a minimal tombstone, so deletes sync too.

## Security

- Extension permissions: `activeTab`, `scripting`, `storage`, `unlimitedStorage`, `contextMenus`, `alarms`. No `<all_urls>`, no persistent content script.
- The extension reads the live DOM only on a user gesture.
- Page metadata is attacker-controlled. Render it as text, validate URLs, never use `innerHTML`.
- Favicons are not hot-linked from third-party services. The current UI uses a letter avatar instead.
- The sync API stores ciphertext and wrapped keys only. The pond key never leaves the device unwrapped; each device seals it with a non-extractable local key.
- The extension syncs with a revocable, board-scoped device token, never the web session cookie.
- The recovery code is a password. Lose it and every passkey and the pond is unrecoverable by design.

## Limitations

- Auto-tagging is heuristic, not a model. The next upgrade is a local KeyBERT/embedding tagger.
- The extension currently targets Chromium and Firefox builds; Safari needs the Apple converter.
- No screenshot capture; OG images are used when the page provides one.
- No import from Pocket/Raindrop yet.
- Related drops are a useful first pass, not a full Obsidian-style graph.
- The sync history is append-only. That is fine at personal scale; a production version should compact it.
- The sync server is designed for a single person. Do not expose pond creation to untrusted users without adding a quota/secret.

## Privacy

See [PRIVACY.md](./PRIVACY.md). The short version: page data is read only on save, encrypted on-device, and the server stores ciphertext.

## Testing

See [docs/testing.md](./docs/testing.md) for the web and extension smoke tests.

## Useful commands

```bash
pnpm typecheck
pnpm test
pnpm --filter @pinboard/web build
pnpm --filter @pinboard/extension build
pnpm --filter @pinboard/extension build:firefox
```
