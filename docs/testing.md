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
