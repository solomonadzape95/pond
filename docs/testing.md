# Testing notes

## Web dashboard

```bash
PORT=3000 pnpm --filter @pinboard/web start
```

Open `http://localhost:3000`:

1. Create a pond and copy the sync code.
2. Drop two different pages with the extension, then drop one again. The duplicate should update the existing card, not create a second one.
3. Search for a tag or title.
4. Open the same URL in a second browser profile, paste the sync code, and confirm the same drops appear.
5. Delete is not exposed in the current UI; tombstone sync is covered by the core store tests.

Admin is gated by `ADMIN_PASSWORD`. With it set, `/admin` redirects to `/admin/login` until the shared password is entered.

API checks:

```bash
curl -i http://localhost:3000/api/health
curl -i http://localhost:3000/api/boards/board_12345678/records
# the second call must be 401
```

## Extension

The extension needs a real user invocation to grant `activeTab`:

- clicking the action popup's **drop this page**
- the real `Cmd/Ctrl+Shift+S` command
- the context menu item

Loading `chrome-extension://<id>/popup.html` as a normal tab does **not** grant `activeTab`, so capture will correctly return “This page cannot be dropped.” That is a test-harness limitation, not a product bug.

For a realistic test use Chrome for Testing and a real action popup or OS-level shortcut. A passing run should show:

```text
popup tabs.query: [{ url: "https://example.com/", title: "Example Domain", active: true }]
sendMessage response ok: true
pins: [{ url: "https://example.com/", title: "Example Domain", note: "action-popup" }]
```

Settings are stored under the namespaced key `pinboard.settings`:

```js
chrome.storage.local.set({
  "pinboard.settings": { syncCode: "pinboard://...", webUrl: "http://localhost:3000" },
});
```

A flat `{ syncCode, webUrl }` object is ignored by design.

### Current extension test

Build both targets:

```bash
pnpm --filter @pinboard/extension typecheck
pnpm --filter @pinboard/extension build
pnpm --filter @pinboard/extension build:firefox
```

Chrome / Edge:

1. Open `chrome://extensions`, enable Developer mode.
2. Load unpacked: `apps/extension/.output/chrome-mv3`.
3. Pin the extension, open its popup, open settings.
4. Paste a **legacy sync code** from the web profile and set the dashboard URL to `http://localhost:3000`.
5. Open a normal `https://` page, click **drop this page** (or use `Cmd/Ctrl+Shift+S` / the context menu).
6. Check the popup receipt, then open the legacy pond in the web app and wait for sync/reload.

Firefox:

1. Open `about:debugging#/runtime/this-firefox`.
2. Load Temporary Add-on: `apps/extension/.output/firefox-mv2/manifest.json`.
3. Use the same settings and capture flow.

Important: the extension still uses the **legacy sync-code path**. It does not yet support the new account/device-token flow. Use the existing legacy pond for this test; new local/account ponds cannot be connected to the extension yet.

What a passing test looks like:

- popup shows `saved.` with tags and a receipt
- the card appears in the legacy pond after sync
- a second capture of the same URL updates instead of duplicating
- disabling the sync code stops sync but keeps local extension data

Check failure states:

- no sync code: capture should stay local and show no account/sync claim
- wrong dashboard URL: receipt shows `dropped locally — sync failed`
- `chrome://` / browser-internal pages: capture is rejected
- loading `chrome-extension://<id>/popup.html` as a normal tab does not grant `activeTab`
