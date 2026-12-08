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
2. It creates a drop locally, writes it to IndexedDB, and auto-tags it.
3. The drop is encrypted on-device with a key derived from your sync code.
4. The ciphertext is pushed to the sync API.
5. Another browser enters the same sync code, pulls the ciphertext, decrypts it locally, and sees the same pond.
6. The dashboard searches titles/tags/notes with MiniSearch and searches meaning with embeddings. Related drops connect by shared tags and nearby embeddings.

The sync code is the only key:

```
pinboard://<boardId>.<syncSecret>
```

The server gets a pond id and an auth token hash. It cannot derive the encryption key.

## Run locally

```bash
pnpm install

# terminal 1
pnpm dev:web

# terminal 2
pnpm dev:extension
```

Open `http://localhost:3000`, create a pond, and copy the sync code.

For the extension:

1. Build it with `pnpm --filter @pinboard/extension build` (or run the dev server).
2. Open `chrome://extensions`, enable Developer mode, and load `.output/chrome-mv3` (or the dev build WXT prints).
3. Open the extension popup → settings, paste the sync code, and set the dashboard URL to `http://localhost:3000`.
4. Drop a page. Open the dashboard and watch it arrive.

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
- **Embeddings** are a fast local hashed bag-of-words model (`hash-v1`, 384 dimensions). This keeps the MVP offline and instant. The interface is deliberately isolated in `packages/core/src/embedding.ts`; swap in Transformers.js + a small ONNX model when you want neural similarity.
- **Search** uses MiniSearch for keyword recall, cosine similarity for semantic recall, and reciprocal rank fusion.
- **Related drops** use shared tags and k-nearest embedding neighbours. The old Sigma graph view has been removed from the app; the core helpers remain.
- **Sync** uses a server sequence cursor (`changes.seq`) so clock skew cannot silently skip records. Local state is pond-scoped: switching sync codes clears the old pond cache and resets the cursor.
- **Drop IDs** are deterministic from `boardId + canonical URL`, so the same URL captured on two devices converges instead of duplicating.
- **Delete** is a minimal tombstone, so deletes sync too.

## Security

- Extension permissions: `activeTab`, `scripting`, `storage`, `unlimitedStorage`, `contextMenus`, `alarms`. No `<all_urls>`, no persistent content script.
- The extension reads the live DOM only on a user gesture.
- Page metadata is attacker-controlled. Render it as text, validate URLs, never use `innerHTML`.
- Favicons are not hot-linked from third-party services. The current UI uses a letter avatar instead.
- The sync API stores ciphertext only. The encryption key is derived with HKDF-SHA-256 from the sync secret and never leaves the device.
- The sync code is a password. Lose it and the pond is unrecoverable by design.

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
