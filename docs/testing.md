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

Settings are stored under the namespaced key `pinboard.settings` as `{ webUrl, syncCode, localPondId, account }`. Older `{ syncCode, webUrl }` settings load unchanged. The pond key is never in settings; it is sealed in the extension's own keyring database.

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
3. Pin the extension and open its popup. With nothing connected, the save view says `saving to this device only`.
4. Drop a page. The receipt says it was saved on this device; nothing is sent to the server.
5. In the web app, sign in, open the account pond, then **profile → settings → devices → connect the extension**. Copy the connect code.
6. In the extension settings, set the dashboard URL, paste the connect code and the pond's recovery code, and click **connect**.
7. The account group shows `connected`. If local drops exist, use **move N local drops into the account pond**.
8. Drop a page. The card appears in the web account pond after sync; the device shows up in the web devices list with a recent `last seen`.

Firefox:

1. Open `about:debugging#/runtime/this-firefox`.
2. Load Temporary Add-on: `apps/extension/.output/firefox-mv2/manifest.json`.
3. Use the same settings and capture flow.

Legacy sync codes still work under **settings → use a legacy sync code** while no account is connected. Each code gets its own pond store, so changing or clearing a code never deletes drops.

What a passing test looks like:

- popup shows `saved.` with tags and a receipt
- the card appears in the account (or legacy) pond after sync
- a second capture of the same URL updates instead of duplicating
- disconnecting revokes the device in the web devices list and keeps the extension's drops

Check failure states:

- nothing connected: capture stays local; the receipt suggests connecting an account
- used or expired connect code: `That connect code is wrong, used, or expired`
- wrong recovery code on connect: the extension connects but stays `connected · locked`; unlock it from settings
- revoking the device from the web app: the next sync shows `access revoked`; captures still save locally
- wrong dashboard URL: receipt shows `dropped locally — sync failed`
- `chrome://` / browser-internal pages: capture is rejected
- loading `chrome-extension://<id>/popup.html` as a normal tab does not grant `activeTab`

## Account and pond lifecycle (web)

- One pond per browser: there is no pond switcher. Any extra local ponds in the browser are combined into the open one on load.
- The top-right **sync** button signs you in, links your pond, unlocks it, or syncs, depending on what is needed. Signing in links or merges the pond automatically.
- **settings → sync → sync automatically** (on by default). Turn it off and nothing syncs until you press the sync button.
- Extension without an account: drops saved in the extension appear in the web app in the same browser within a second or two (toast: "1 drop from the extension.").
- Legacy pond + signed in: **settings → sync → move into my account** shows a recovery code once and clears the sync code from the browser. The same drops keep syncing as the account pond.
- **settings → data → delete local copy** removes only this browser's copy of a synced pond; for a local pond it deletes the pond.
- **settings → account → delete account** requires typing `delete`. Cached drops stay on the device as a local pond.
- Passkeys: **settings → sync → add a passkey**, then on another device the unlock dialog offers **unlock with a passkey**. Needs PRF support (Chrome 116+, Firefox 139+ desktop); Safari and synced passkeys still need real-device checks.
- Smart search: with at least one drop, a "smarter search" card appears once. **turn it on** downloads the model (about 20 MB) and upgrades drops in the background; settings → data → smart search shows progress. Searching "night theme" should find a "dark mode" drop. **no thanks** hides the card for good; the switch in settings still works.
