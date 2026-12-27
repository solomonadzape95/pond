# Pond Extension — Store Assets & Listing Copy

All promotional images, store icons (built from the site's `pd` monogram), and screenshots are ready to upload directly to the Chrome Web Store, Microsoft Edge Add-ons, and Firefox Add-ons (AMO).

## File Upload Matrix

| File | Dimensions | Color | Where to upload |
| :--- | :--- | :--- | :--- |
| `icon-128-chrome.png` | `128×128` | RGBA (16px safe margin) | Chrome Web Store — Store Icon |
| `icon-300-edge.png` | `300×300` | RGBA | Microsoft Edge Add-ons — Store Logo |
| `icon-512-master.png` | `512×512` | RGBA | Firefox Add-ons (AMO) — Add-on Icon / Social |
| `promo-small-440x280.png` | `440×280` | 24-bit RGB (no alpha) | Chrome Web Store & Edge Add-ons — Small Promo Tile |
| `promo-marquee-1400x560.png` | `1400×560` | 24-bit RGB (no alpha) | Chrome Web Store & Edge Add-ons — Marquee Promo Tile |
| `screenshot-1-drop.png` | `1280×800` | 24-bit RGB (no alpha) | Chrome, Edge, Firefox — Screenshot 1 (One-click capture) |
| `screenshot-2-search.png` | `1280×800` | 24-bit RGB (no alpha) | Chrome, Edge, Firefox — Screenshot 2 (Instant toolbar search) |
| `screenshot-3-related.png` | `1280×800` | 24-bit RGB (no alpha) | Chrome, Edge, Firefox — Screenshot 3 (Related drops & context menus) |
| `screenshot-4-import-sync.png` | `1280×800` | 24-bit RGB (no alpha) | Chrome, Edge, Firefox — Screenshot 4 (E2EE sync & X bookmarks import) |

---

## Listing Copy

### Name
`pond`

### Short Description (109 chars — fits Chrome 132-char & Edge/Firefox limits)
`A quiet pond for the drops you want to keep. Save once, tag automatically, and find it again by meaning.`

### Category
`Productivity` (Chrome/Edge) · `Bookmarks` (Firefox AMO)

### Detailed Description
```text
pond is a quiet, local-first home for the links, references, and passages you want to keep.

SAVE IN ONE CLICK
• Click the toolbar icon, press Cmd/Ctrl+Shift+S, or right-click any page, link, or highlighted passage.
• pond captures the title, URL, description, preview image, and selected text locally in milliseconds — with automatic tags you can edit inline before saving.

FIND IT AGAIN — WITHOUT LEAVING YOUR TAB
• Press / in the popup to search your entire pond by title, tags, notes, or semantic meaning.
• Every saved page surfaces related drops already in your pond.
• Revisit any saved URL to edit tags or notes in place, or undo a removal with one click.

BRING YOUR X BOOKMARKS
• Open your signed-in X bookmarks page (x.com/i/bookmarks) and import up to 1,000 bookmarks into your pond in one click, with automatic deduplication and live progress.

PRIVATE BY DESIGN
• Works completely offline with no account required — drops stay in your browser's local storage.
• When you choose to sync across devices, every drop is encrypted on-device with a 256-bit AES-GCM key before leaving your browser. The server only stores ciphertext.
• No analytics, no ads, no background page reading, and no tracking.
```

---

## Privacy & Permission Justifications (for Store Reviewers)

### Single Purpose Statement
`Save, organize, search, and sync web pages, links, and highlights into the user's private encrypted Pond bookmark collection.`

### Permissions
- **`activeTab` & `scripting`**: Only reads the active tab's URL, title, meta description, Open Graph image, favicon, and selected text after an explicit user action (clicking the popup Save button, pressing `Cmd/Ctrl+Shift+S`, using a right-click context menu, or clicking "Import bookmarks" on the user's open X bookmarks tab). Never inspects pages passively in the background.
- **`storage` & `unlimitedStorage`**: Stores the user's local drops, settings, and offline search/sync cache in browser storage and IndexedDB.
- **`contextMenus`**: Adds three right-click menu actions: *Drop page into the pond*, *Drop link into the pond*, and *Drop highlight into the pond*.
- **`alarms`**: Schedules periodic encrypted background sync (every 5 minutes) when the user has opted into syncing with an account.
- **Content script (`https://<your-domain>/*`)**: Runs exclusively on the Pond web app origin to bridge local-only drops saved in the extension to the Pond web app in the same browser.

### Privacy Policy URL
`https://<your-pond-domain>/privacy`

---

## Firefox AMO Source Code Review Notes
Upload `apps/extension/.output/pinboardextension-0.1.0-sources.zip` alongside `pinboardextension-0.1.0-firefox.zip` and include these build instructions:

```text
Environment: Node.js 22+, pnpm 9+ (macOS or Linux)
Commands:
  pnpm install
  WXT_PUBLIC_WEB_URL=https://<your-pond-domain> pnpm --filter @pinboard/extension build:firefox

Built extension output: apps/extension/.output/firefox-mv2/
```
