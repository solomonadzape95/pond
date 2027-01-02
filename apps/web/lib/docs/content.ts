/**
 * Pond documentation content and pure helpers.
 *
 * Kept free of React and browser APIs so it can be imported by server
 * components, client components, and unit tests alike. Inline text supports a
 * tiny Markdown subset: `code`, **bold**, [label](href), and <kbd>keys</kbd>.
 */

export const DOC_SLUGS = [
  "quickstart",
  "shortcuts",
  "extension",
  "x-bookmarks",
  "auto-tagging",
  "search",
  "encryption",
  "pairing",
  "self-hosting",
] as const;

export type DocSlug = (typeof DOC_SLUGS)[number];

export const DOC_CATEGORIES = [
  "Start",
  "Capture",
  "Find & Organize",
  "Sync & Security",
  "Self-Hosting",
] as const;

export type DocCategory = (typeof DOC_CATEGORIES)[number];

export type DocNavIcon = "start" | "capture" | "organize" | "security" | "server";

export type DocHomeIcon = "bookmark" | "tags" | "search" | "shield" | "key" | "server";

export type DocCalloutVariant = "info" | "tip" | "warning";

export type DocBlock =
  | { type: "paragraph"; text: string }
  | { type: "heading"; level: 2 | 3; id: string; text: string }
  | { type: "callout"; variant: DocCalloutVariant; title: string; text: string }
  | { type: "code"; language: string; filename?: string; code: string }
  | { type: "table"; headers: string[]; rows: string[][] }
  | { type: "list"; items: string[] }
  | { type: "steps"; items: string[] };

export type DocPage = {
  slug: DocSlug;
  title: string;
  navTitle?: string;
  category: DocCategory;
  summary: string;
  updated: string;
  blocks: DocBlock[];
};

export type DocNavItem = {
  slug: DocSlug;
  title: string;
  href: string;
};

export type DocNavGroup = {
  id: string;
  title: DocCategory;
  icon: DocNavIcon;
  items: DocNavItem[];
};

export type DocHomeLink = {
  label: string;
  slug: DocSlug;
  href: string;
};

export type DocHomeCard = {
  id: string;
  icon: DocHomeIcon;
  title: string;
  description: string;
  links: DocHomeLink[];
};

export type DocHomeSection = {
  id: string;
  title: string;
  cards: DocHomeCard[];
};

export type DocSearchResult = {
  slug: DocSlug;
  title: string;
  description: string;
  href: string;
  category: DocCategory;
  score: number;
  excerpt: string;
  matchedHeadings: string[];
};

export const DOCS_UPDATED = "December 2026";

// ---------------------------------------------------------------------------
// Block helpers
// ---------------------------------------------------------------------------

const p = (text: string): DocBlock => ({ type: "paragraph", text });

const h2 = (id: string, text: string): DocBlock => ({
  type: "heading",
  level: 2,
  id,
  text,
});

const callout = (
  variant: DocCalloutVariant,
  title: string,
  text: string,
): DocBlock => ({ type: "callout", variant, title, text });

const codeBlock = (language: string, filename: string, code: string): DocBlock => ({
  type: "code",
  language,
  filename,
  code,
});

const table = (headers: string[], rows: string[][]): DocBlock => ({
  type: "table",
  headers,
  rows,
});

const ul = (...items: string[]): DocBlock => ({ type: "list", items });

const steps = (...items: string[]): DocBlock => ({ type: "steps", items });

// ---------------------------------------------------------------------------
// Pages
// ---------------------------------------------------------------------------

const PAGES: DocPage[] = [
  {
    slug: "quickstart",
    title: "Quickstart",
    category: "Start",
    summary:
      "Go from an empty pond to a tagged, searchable library in a few minutes — local first, with sync there when you want it.",
    updated: DOCS_UPDATED,
    blocks: [
      callout(
        "info",
        "Your pond lives on this device first",
        "Pond works in the browser with no account. Drops are stored in this browser's IndexedDB; nothing leaves the device until you sign in and choose to sync.",
      ),
      h2("open-your-pond", "Open your pond"),
      p(
        "Visit [pond home](/) to open your pond. Your first visit creates a local pond automatically — there is no setup wizard and no email required. Add a page by pasting its URL into the drop field, or install the extension to save pages as you browse.",
      ),
      steps(
        "Open [pond home](/). If you are starting fresh you will see an empty pond ready for its first link.",
        "Paste a URL into the drop field and press Enter. Pond reads the title, description, preview image, and favicon, then tags the drop on-device.",
        "Open the drop to edit its title, tags, or note, mark it for read later, archive it, or delete it.",
      ),
      h2("save-from-the-extension", "Save from the extension"),
      p(
        "Install the [browser extension](/docs/extension) for one-click saving. From the toolbar popup you can review the title, adjust auto-suggested tags, add a note, toggle read later, and press save. The right-click menu can drop a page, a link, a highlighted selection, or save as unread without opening the popup. Press `<kbd>⌘⇧S</kbd>` (`Ctrl+Shift+S` on Windows and Linux) to save the current page directly.",
      ),
      ul(
        "**Toolbar button:** review the current page, its suggested tags, and related drops from your pond, then save.",
        "**Right-click menu:** drop the page, a link, a highlighted selection, or save as unread.",
        "**Address bar:** type `pd` and a query to search your pond from the omnibox. See [Keyboard shortcuts](/docs/shortcuts) for every shortcut.",
      ),
      h2("find-anything", "Find anything again"),
      p(
        "The search field sits at the top of your pond. Start typing anywhere to focus it, then search by words or by meaning. Structured operators narrow results without leaving the keyboard: `#design`, `site:github.com`, `is:unread`, or an exact phrase in quotes. Full syntax is in [Search](/docs/search).",
      ),
      p(
        "Related drops appear beside the open drop, connected by shared tags and close embeddings. Tag suggestions come from four on-device layers — see [Auto-tagging](/docs/auto-tagging).",
      ),
      h2("sync-across-browsers", "Sync across browsers"),
      steps(
        "Open profile → settings → sync and press **sync** to sign in and link this local pond to your account.",
        "Save the recovery code that is shown once. It wraps your pond key and is the only way to unlock the pond on a new device if you do not add a passkey.",
        "On another browser, sign in with the same account and unlock with your recovery code or a passkey. Drops are decrypted locally after syncing.",
        "To connect the extension, open profile → settings → devices and use **pair this browser’s extension** or send a quick pair code to another browser. See [Pairing & devices](/docs/pairing).",
      ),
      callout(
        "tip",
        "Add a passkey for one-tap unlocks",
        "In profile → settings → sync, press **add a passkey**. A PRF-capable passkey (Chrome/Edge 116+, Firefox 139+ desktop) can unwrap your pond key without typing the recovery code. The recovery code continues to work as a fallback.",
      ),
      h2("bring-your-links-with-you", "Bring your links with you"),
      p(
        "Profile → settings → data imports bookmarks from Chrome, Firefox, Safari, Linkding, Pinboard, Raindrop, and Pocket (HTML), or a Pond JSON export. Exports download a plain JSON copy or a bookmarks HTML file; neither contains your sync code, recovery code, or any key. If your bookmarks live on X, the extension can import them directly — see [Import X bookmarks](/docs/x-bookmarks).",
      ),
      h2("host-it-yourself", "Host it yourself"),
      p(
        "Pond ships with a `render.yaml` blueprint for Render: a Next.js web service, SQLite on a persistent disk at `/data`, and a health check at `/api/health`. The full environment variable reference and extension build steps live in [Self-hosting](/docs/self-hosting).",
      ),
      callout(
        "warning",
        "Clearing browser data deletes unsynced drops",
        "A local-only pond lives in this browser's storage. Clearing site data, resetting the browser, or deleting the pond removes those drops for good. Sign in and sync, or export your JSON first.",
      ),
    ],
  },
  {
    slug: "shortcuts",
    title: "Keyboard shortcuts",
    navTitle: "Keyboard shortcuts",
    category: "Start",
    summary:
      "Every shortcut in the extension, popup, omnibox, and Pond home — plus the docs search keys.",
    updated: DOCS_UPDATED,
    blocks: [
      p(
        "Pond keeps its shortcuts out of the way. The extension handles saving while you browse; the popup handles quick review; the web app focuses search as soon as you start typing.",
      ),
      h2("extension-shortcuts", "Extension shortcuts"),
      table(
        ["Shortcut", "Where", "Action"],
        [
          [
            "`Cmd+Shift+S` (macOS)",
            "Any page",
            "Save the current page to your pond. On Windows and Linux the manifest default is `Ctrl+Shift+S`; change it at `chrome://extensions/shortcuts` or in Firefox's add-on shortcut settings.",
          ],
          [
            "`/`",
            "Popup",
            "Open search across the connected pond. Works when you are not typing in a field.",
          ],
          ["`↑` / `↓`", "Popup search", "Move the highlight through search results."],
          ["`Enter`", "Popup search", "Open the highlighted drop's URL."],
          [
            "`Enter`",
            "Popup drop view",
            "Save the page (or save changes when editing an existing drop) while not typing in a field, button, or link.",
          ],
          [
            "`Cmd+Enter` / `Ctrl+Enter`",
            "Popup drop view",
            "Save from anywhere in the drop view, including while a text field is focused.",
          ],
          [
            "`Esc`",
            "Popup",
            "Close the editor, clear the search query, leave search, or leave settings.",
          ],
          [
            "`Enter` / `,`",
            "Tag fields",
            "Commit the tag you typed. `Backspace` in an empty field removes the last tag.",
          ],
        ],
      ),
      h2("omnibox-search", "Search from the address bar"),
      p(
        "The extension registers `pd` as its omnibox keyword. Type `pd` followed by Space or Tab in the browser address bar, then type what you remember. Suggestions show up to six matching drops with their domain and top tags.",
      ),
      ul(
        "Press `Enter` on a suggestion to open that drop's URL in the current tab.",
        "Type a full `http(s)://` URL and press `Enter` to open it directly.",
        "Type any other query and press `Enter` to open your pond at `/?q=<query>` with the search already running.",
        "Use the browser's new-tab modifier (usually `Alt+Enter` / `Option+Enter`) to open the result in a new tab.",
      ),
      p(
        "The omnibox uses the same structured syntax as the pond search — `#tag`, `site:domain`, `is:unread`, and plain words all work. See [Search](/docs/search).",
      ),
      h2("pond-home", "Pond home"),
      ul(
        "**Start typing any printable character:** it jumps into the search field so you never have to click it first.",
        "**`Esc` in the search field:** clears the query; with an empty query it leaves the results view.",
        "**`Esc` in a drop sheet or dialog:** closes it. `Tab` and `Shift+Tab` stay inside an open dialog or sheet.",
        "**Sort menu:** when it is open, `↑` and `↓` move through options and `Enter` or `Space` selects one; `Esc` closes it.",
      ),
      h2("docs-search", "Docs search"),
      table(
        ["Shortcut", "Action"],
        [
          ["`Cmd+K` / `Ctrl+K`", "Open the docs search modal from any documentation page."],
          [
            "`/`",
            "Open docs search when you are not typing in an input, textarea, or editable element.",
          ],
          ["`↑` / `↓`", "Move through results in the modal."],
          ["`Enter`", "Open the highlighted documentation page."],
          ["`Esc`", "Close the modal and return focus to where you were."],
        ],
      ),
      callout(
        "info",
        "Browser-reserved shortcuts",
        "Some browsers or password managers reserve combinations such as `Cmd+Shift+S`. If the save shortcut does not fire, set a different binding at `chrome://extensions/shortcuts` (Chromium) or in the extension's shortcut settings in Firefox. The toolbar button and right-click menu always work.",
      ),
    ],
  },
  {
    slug: "extension",
    title: "Browser extension",
    navTitle: "Browser extension",
    category: "Capture",
    summary:
      "Install Pond for Chrome, Edge, or Firefox, save pages from anywhere, and keep the extension updated — without giving it access to every tab.",
    updated: DOCS_UPDATED,
    blocks: [
      p(
        "The extension is a small Manifest V3 add-on that reads the page you are on only when you ask it to. It shares `@pinboard/core` with the web app, so captures land in the same local pond or synced account pond.",
      ),
      h2("supported-browsers", "Supported browsers"),
      table(
        ["Browser", "Build", "Notes"],
        [
          [
            "Chrome / Chromium",
            "`pond-chrome.zip` (or store listing if configured)",
            "Minimum Chrome 116. Also works in Brave, Arc, Vivaldi, and Ardia.",
          ],
          [
            "Edge",
            "`pond-chrome.zip` (or store listing if configured)",
            "Uses the Chromium build and `edge://extensions`.",
          ],
          [
            "Firefox",
            "`pond-firefox.zip` / `pond-firefox.xpi` (or store listing if configured)",
            "Minimum Firefox 109. Self-hosted builds point Firefox at the site's `updates.json`.",
          ],
          [
            "Safari",
            "Not shipped directly",
            "Needs Apple's converter from a Chromium build; not covered by the bundled download.",
          ],
        ],
      ),
      h2("install", "Install from your pond"),
      p(
        "Open [pond home](/) or profile → settings → extension. Each browser gets a direct link when a store listing is configured (`NEXT_PUBLIC_CHROME_STORE_URL`, `NEXT_PUBLIC_FIREFOX_STORE_URL`, `NEXT_PUBLIC_EDGE_STORE_URL`); otherwise Pond downloads the bundled build from `/downloads/`.",
      ),
      steps(
        "**Chromium (Chrome, Edge, Brave, Arc):** download and unzip `pond-chrome.zip`, open `chrome://extensions` (or `edge://extensions`), turn on Developer mode, and choose **Load unpacked**.",
        "**Firefox:** download `pond-firefox.zip`, open `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on**, and pick the zip or `manifest.json`.",
        "**Connect:** click the Pond icon. With no account, drops stay in the extension's local pond and sync to your browser's Pond page through a same-origin bridge. With an account, use [pairing](/docs/pairing).",
      ),
      h2("one-command-update", "One-command install and update"),
      p(
        "On macOS, Linux, and WSL you can install or update the unpacked Chromium build in one command. It downloads the latest zip from your Pond origin into `~/.pond-extension` (or `$POND_EXT_DIR`), keeps the folder path stable so the extension ID and storage survive, and reloads Pond automatically in Ardia when its CLI is available.",
      ),
      codeBlock(
        "sh",
        "install or update (macOS / Linux)",
        `curl -fsSL https://pond.thesolenoid.space/api/extension/update.sh | sh`,
      ),
      p(
        "Pass `--dir <path>` when running the script directly, or set `POND_EXT_DIR`, to install elsewhere. On Windows, the PowerShell equivalent does the same into `%USERPROFILE%\\.pond-extension` or `$env:POND_EXT_DIR`:",
      ),
      codeBlock(
        "powershell",
        "install or update (Windows)",
        `irm https://pond.thesolenoid.space/api/extension/update.ps1 | iex`,
      ),
      callout(
        "tip",
        "Update in place",
        "Unzip a new build into the same folder and click **Reload** on the extensions page. Do not remove the old extension first — reloading in place keeps its extension ID (`ebhabidddfginapikhckdocmpgldjaog`), storage, and local drops.",
      ),
      h2("automatic-updates", "Automatic updates"),
      p(
        "Self-hosted Firefox builds include an `update_url` pointing at `https://<your-pond>/downloads/updates.json`, generated at build time with the XPI's SHA-256 hash and version. Firefox checks that manifest and updates the add-on automatically. Local builds (`localhost`) and builds made with `WXT_AMO_LISTED=1` omit the update URL because AMO manages updates itself.",
      ),
      p(
        "The web app also compares its bundled version (from `/api/extension/version`) with the connected extension. When the extension's bridge answers on the pond page, it receives the deployed version and shows an update bar in the popup with a copyable update command and a direct zip download.",
      ),
      h2("what-it-reads", "What it reads — and what it never does"),
      ul(
        "**Permissions:** `activeTab`, `scripting`, `storage`, `unlimitedStorage`, `contextMenus`, and `alarms`. There is no `<all_urls>` permission and no persistent content script.",
        "**On save (toolbar, right-click, or shortcut):** it reads the page URL, title, meta description, Open Graph image, favicon, selected text, and page metadata used for auto-tagging.",
        "**In the popup:** it reads the active tab's metadata when opened so it can show the preview. It does not record browsing history or read pages in the background.",
        "**The only automatic content script** runs on your Pond web origin. It relays drops between the extension and the page in the same browser for device-only ponds.",
        "**Sync** checks for changes with a periodic alarm using a revocable device token — never your web session cookie.",
      ),
      h2("saving-pages", "Saving pages"),
      p(
        "Clicking the toolbar icon opens the popup for the current page. You see the page title, domain, selection (if any), suggested tags from the auto-tagger, related drops from your pond, and controls for **read later**, **note**, and tags. Press **save** to drop it, or edit an already-saved page and press **save changes**. The receipt shows related drops and links to open the pond.",
      ),
      ul(
        "Right-click a page: **Drop page into the pond**.",
        "Right-click a link: **Drop link into the pond**.",
        "Select text and right-click: **Drop highlight into the pond**.",
        "Right-click a page or link: **Drop as unread (read later)**.",
        "Press `<kbd>⌘⇧S</kbd>` / `Ctrl+Shift+S` to save the current page without opening the popup.",
        "Use the `pd` omnibox keyword to search your pond from the address bar.",
      ),
      p(
        "In the popup you can also search your pond with `/`, edit or delete drops, undo a delete, manage [auto-tag rules](/docs/auto-tagging), and connect or disconnect the [account sync](/docs/pairing).",
      ),
      h2("local-bridge", "How the extension and web app share a local pond"),
      p(
        "Without an account, the extension keeps a device-only pond in its own local storage. When you open Pond in the same browser, the extension's bridge script (which runs only on the Pond origin) exchanges drops with the page. Each incoming drop is re-validated and rebuilt with `makePin` before it is stored; duplicates by canonical URL are skipped, including tombstones.",
      ),
      callout(
        "info",
        "Build with your own URL",
        "When self-hosting, build the extension against your dashboard URL so it knows where to sync: `WXT_PUBLIC_WEB_URL=https://your-dashboard.example pnpm --filter @pinboard/extension build`. See [Self-hosting](/docs/self-hosting).",
      ),
    ],
  },
  {
    slug: "x-bookmarks",
    title: "Import X bookmarks",
    navTitle: "Import X bookmarks",
    category: "Capture",
    summary:
      "Move your X bookmarks into Pond from the extension, with a chosen limit, progress, and de-duplication.",
    updated: DOCS_UPDATED,
    blocks: [
      p(
        "The extension includes a migrator for your X bookmarks timeline. It reads only the bookmarked posts currently rendered on the page you have open, and only when you press **import** — nothing is scraped in the background.",
      ),
      h2("before-you-start", "Before you start"),
      ul(
        "Sign in to X in the browser where Pond's extension is installed.",
        "Open your bookmarks timeline at `x.com/i/history`. Older `x.com/i/bookmarks` and `twitter.com` URLs are also recognized.",
        "Make sure the extension is connected to the pond you want to import into (a local pond or your synced account pond).",
      ),
      h2("import-steps", "Import steps"),
      steps(
        "Open `x.com/i/history` and wait for a few bookmarks to load.",
        "Click the Pond extension icon. On an X bookmarks URL the popup shows the **import x bookmarks** card instead of the usual save controls. The card badge shows the host and path it detected.",
        "Pick a preset — 25, 100, 250, 500, or 1000 posts — or type a custom limit from 1 to 1000. The default is 100.",
        "Press **import <n> bookmarks**. Keep the tab open while the extension scrolls the timeline; the popup can be closed and the import keeps running in the background.",
        "When it finishes, the popup reports how many posts were imported and skipped. Use **open pond** to see them, or start another import.",
      ),
      p(
        "If you actually want to save the bookmarks page itself as a drop, choose **save this bookmarks URL instead** at the bottom of the card.",
      ),
      h2("what-gets-saved", "What gets saved"),
      p("Each bookmarked post becomes a normal drop:"),
      table(
        ["Field", "Value"],
        [
          ["URL", "`https://x.com/<handle>/status/<id>`"],
          ["Title", "`<name> (@<handle>): <first ~120 characters of the post>`"],
          ["Description", "The post text (whitespace collapsed, up to 2,000 characters)"],
          [
            "Image",
            "A post photo or video poster from `pbs.twimg.com` (profile images, banners, and emoji are excluded)",
          ],
          [
            "Tags & notes",
            "Auto-tagged locally like any other drop; you can edit each one afterward.",
          ],
        ],
      ),
      ul(
        "**Lazy timeline:** the importer scrolls the bookmarks list, collects posts as they appear, and restores your original scroll position when done.",
        "**De-duplication:** posts already in the pond are skipped by canonical URL, so re-running an import only adds what is new.",
        "**One import at a time:** progress is reported (found vs. limit) while the tab scrolls, and a cheap periodic keep-alive keeps the service worker running.",
      ),
      h2("x-import-troubleshooting", "Troubleshooting"),
      table(
        ["Message", "What to do"],
        [
          [
            "“Open your X bookmarks page (x.com/i/history or x.com/i/bookmarks) in this tab first.”",
            "Navigate the active tab to your signed-in bookmarks timeline before opening the popup.",
          ],
          [
            "“No bookmarks were found on this page. Scroll the list once and try again.”",
            "Scroll the timeline manually to wake up X's lazy loader, then run the import again.",
          ],
          [
            "Only a few posts imported",
            "X virtualizes the timeline and may throttle fast scrolling. Try a smaller limit, or run the import again later; duplicates are skipped.",
          ],
        ],
      ),
      callout(
        "warning",
        "Reads only when you press import",
        "The migrator injects its scraper only after you click the import button and only for the open X tab. It does not run on other pages or in the background, and the resulting drops follow the same local-first, encrypted-sync rules as everything else in Pond.",
      ),
    ],
  },
  {
    slug: "auto-tagging",
    title: "Auto-tagging",
    navTitle: "Auto-tagging",
    category: "Find & Organize",
    summary:
      "Four on-device layers turn a saved page into useful tags — plus your own URL-based rules and tag cleanup tools.",
    updated: DOCS_UPDATED,
    blocks: [
      p(
        "Every new drop gets a small set of tags without sending page data anywhere. Pond runs four layers in order: curated taxonomy, structured metadata, keyphrases, and an optional on-device language model.",
      ),
      h2("four-layers", "The four layers"),
      steps(
        "**Topic taxonomy, domains, and URL paths.** A curated registry of topics and aliases scores matches in the title, headings, meta keywords, selection, note, description, URL, and body (up to 4,000 characters). Domain rules add tags for known sites (for example `github.com` → `open source`, `dev tools`), and URL path rules catch things like `/docs` or `/recipes`.",
        "**Structured page metadata.** `meta keywords` and Schema.org page types are mapped to tags: articles become `writing`, video pages become `video`, software pages become `saas` and `dev tools`, products become `product`, and profiles become `profile`.",
        "**Local keyphrase fallback.** If the first two layers produce fewer than four tags, Pond extracts weighted unigrams and bigrams from the title, headings, description, selection, note, and body, filtering out stopwords and boilerplate.",
        "**On-device model tags (smart search on).** With [smart search](/docs/search) enabled, `all-MiniLM-L6-v2` re-embeds each drop in a Web Worker. Candidate phrases from the drop's own text are embedded too and ranked KeyBERT-style with maximal marginal relevance, adding up to three non-overlapping tags (total cap six).",
      ),
      callout(
        "info",
        "Model tags sync, results stay yours",
        "Embeddings and model-added tags are produced in your browser. The new vectors are encrypted with the drop before syncing, so other devices never recompute them and the server never sees them.",
      ),
      h2("cap-and-order", "How tags are chosen"),
      ul(
        "The first extraction layer caps results at six tags, sorting by score and then alphabetically.",
        "Common words, boilerplate UI text, numbers, and phrases over the length limit are ignored.",
        "Overlapping tags are skipped — adding `design` next to `web design` or `design systems` is avoided.",
        "Suggested tags appear in the drop form before you save; remove any you do not want or add your own.",
      ),
      h2("auto-tag-rules", "Auto-tag rules"),
      p(
        "Add your own URL-based rules in profile → settings → tags & rules → auto-tag rules. Rules are Linkding-style: one rule per line, a URL pattern followed by tags. Quote tags that contain spaces, and start a line with `#` to leave a comment. Matching rules add their tags to new drops saved in the web app; the extension has its own auto-tag rules editor in its popup settings for browser captures.",
      ),
      codeBlock(
        "text",
        "auto-tag rules",
        `youtube.com video
reddit.com/r/Music music reddit
awwwards.com "web design" inspiration
# comment`,
      ),
      p(
        "Use the **test a url** field under the rules editor to preview which tags the draft rules would add before you save. The rule count in the header shows how many rules are parsed.",
      ),
      h2("clearing-and-editing", "Clearing and editing tags"),
      ul(
        "**Clear all tags:** in the extension popup's tag editor (for a new drop or an existing drop's edit view), press **clear** beside the tags label. Its accessible name is “Clear all tags”; it empties every tag chip and the tag input at once so you can start fresh.",
        "**Remove one tag:** click `×` on a tag chip, or press `Backspace` in an empty tag field to remove the last tag.",
        "**Add tags:** type and press `Enter` or `,`; paste comma-separated tags to add them in bulk. Tags are lowercased and de-duplicated; the extension caps a drop at 20 tags.",
        "**Edit on the web:** open a drop, click edit, and use the `#tag` pill input; tags save when you save changes. The add-link form and bulk select mode use the same input.",
      ),
      h2("managing-tags", "Managing tags across your pond"),
      p(
        "Profile → settings → tags & rules includes a tag manager listing every tag with its drop count. Filter tags by name, sort by most used, least used, A–Z, or Z–A, rename a tag (merging into an existing tag when the name already exists), or delete a tag from every drop. Renaming and deleting update all affected drops.",
      ),
      callout(
        "tip",
        "Smart search makes tags better",
        "Layer 4 only runs after the local MiniLM model is downloaded and ready. Until then, the first three layers still tag new drops, and existing drops keep their keyword vectors. Turn smart search on in profile → settings → data.",
      ),
    ],
  },
  {
    slug: "search",
    title: "Search",
    category: "Find & Organize",
    summary:
      "Find drops by keyword, meaning, or structured operators — all on your device.",
    updated: DOCS_UPDATED,
    blocks: [
      p(
        "Pond's search bar combines fast keyword recall with optional on-device semantic search, then fuses both rankings. Type anywhere on Pond home to focus the field, or start from the extension popup or the `pd` omnibox keyword.",
      ),
      h2("operators", "Structured operators"),
      p(
        "Operators can be mixed with free text and with each other. Everything is case-insensitive; tag matching normalizes spaces and hyphens to hyphens.",
      ),
      table(
        ["Syntax", "Matches", "Example"],
        [
          [
            "`#tag` or `tag:tag`",
            "Drops with that tag. Quote it for multi-word tags: `#\"web design\"`.",
            "`#design` · `tag:rust`",
          ],
          [
            "`-#tag`, `-tag:tag`, `not #tag`",
            "Exclude drops with that tag.",
            "`-#spam` · `not #archived`",
          ],
          [
            "`site:domain`",
            "Drops from that domain or any subdomain (`www.` is ignored).",
            "`site:github.com`",
          ],
          [
            "`-site:domain`, `not site:domain`",
            "Exclude that domain and its subdomains.",
            "`-site:medium.com`",
          ],
          [
            "`is:unread` / `is:read`",
            "Filter by read-later status. `-is:unread` is the same as `is:read`; `-is:read` is `is:unread`.",
            "`is:unread`",
          ],
          [
            "`is:archived` / `is:active`",
            "Show archived drops, or exclude them explicitly. Archived drops are hidden by default unless you ask for them.",
            "`is:archived` · `is:active`",
          ],
          [
            "`\"exact phrase\"`",
            "Require the phrase in the drop's searchable text (title, description, summary, note, selection, URL, reader text, or tags).",
            "`\"dark mode\"`",
          ],
          [
            "Free text",
            "Boosted keyword matches, plus semantic matches when smart search is ready.",
            "`night theme gallery`",
          ],
        ],
      ),
      callout(
        "info",
        "Filtered-only queries sort newest first",
        "When a query contains only operators (no free text), Pond filters the pond and sorts matching drops by newest first. Add words or a quoted phrase to switch to ranked keyword + semantic results.",
      ),
      h2("keyword-search", "Keyword recall"),
      p(
        "Keyword search uses MiniSearch over titles, descriptions, summaries, tags, domains, notes, selections, URLs, and reader text (up to 6,000 characters per drop). Titles and tags get the strongest boosts, matching is prefix-aware, and fuzzy matching (`0.2`) catches small typos:",
      ),
      table(
        ["Field", "Boost"],
        [
          ["Title", "3"],
          ["Tags", "2.5"],
          ["Note", "2"],
          ["Selection", "2"],
          ["Summary", "1.5"],
          ["Description, domain, URL", "1"],
          ["Reader text", "0.7"],
        ],
      ),
      h2("semantic-search", "Smart search (meaning)"),
      p(
        "Smart search is optional and off until you turn it on in profile → settings → data (Pond asks once when you already have drops). It downloads the quantized `Xenova/all-MiniLM-L6-v2` model (about 20 MB compressed) from your Pond site — never a third-party CDN — and runs it in a Web Worker with ONNX Runtime Web. The model and runtime are served from `/models/` and `/ort/` and cached by the browser.",
      ),
      ul(
        "**Embeddings:** every drop gets an embedding on-device; existing drops are re-embedded in the background in batches, with progress shown in settings.",
        "**Query matching:** a query is embedded and compared with drop vectors by cosine similarity. Matches below a 0.3 floor are discarded as noise.",
        "**Older drops:** drops saved before smart search use a fast local `hash-v1` vector. Pond only compares a drop with a query vector from the same model, so old drops stay searchable while they upgrade.",
        "**Sync:** new embedding vectors are encrypted with the drop and synced; other devices do not recompute them.",
        "**Fallback:** if the model fails to download, keyword search keeps working.",
      ),
      h2("ranking", "Ranking and related drops"),
      p(
        "Keyword and semantic result lists are combined with reciprocal rank fusion: each hit adds `1 / (60 + rank + 1)` to its score, and the top 40 are returned. Related drops in the open drop sheet show up to six neighbours by embedding similarity (thresholds: 0.28 for local hash vectors and 0.42 for MiniLM vectors), alongside connections from shared tags.",
      ),
      h2("search-everywhere", "Search from everywhere"),
      ul(
        "**Pond home:** start typing any character to jump into the search bar. Press `Esc` to clear.",
        "**Extension popup:** press `/` to search the connected pond, use `↑`/`↓` and `Enter` to open a result, and edit or delete drops from the results list.",
        "**Address bar:** type `pd` in the omnibox. Suggestions show matching drops; pressing Enter on a non-URL query opens `/?q=<query>`.",
        "**Saved bundles:** searches and filters can be saved as named bundles from the browse toolbar and reopened later.",
      ),
      h2("syntax-cheatsheet", "Syntax cheat sheet"),
      codeBlock(
        "text",
        "example queries",
        `night theme gallery
#"web design" -#spam site:awwwards.com
is:unread is:active "long read"
site:github.com -site:gist.github.com rust async`,
      ),
      callout(
        "tip",
        "Search by what it felt like",
        "With smart search on, a query such as “quiet reading app for the morning” can match a drop titled “Minimal RSS reader” even if none of those words appear in it. Structured operators still filter before both rankings run.",
      ),
    ],
  },
  {
    slug: "encryption",
    title: "Encryption & keys",
    navTitle: "Encryption & keys",
    category: "Sync & Security",
    summary:
      "How Pond encrypts drops on-device, wraps your pond key with a recovery code or passkey, and what the server can and cannot see.",
    updated: DOCS_UPDATED,
    blocks: [
      p(
        "Pond is local first and encrypted before sync. Your drops are created and stored on your device; when you sync, each drop is sealed with a pond key (a random 256-bit DEK) that never leaves your browser unwrapped.",
      ),
      h2("what-is-encrypted", "What the server sees"),
      table(
        ["Data", "Where it lives", "Readable by server?"],
        [
          [
            "Drops (URL, title, description, tags, notes, highlights, embeddings, reader text)",
            "IndexedDB locally; encrypted ciphertext on the sync API",
            "No — AES-256-GCM ciphertext only",
          ],
          [
            "Pond key (DEK, 32 random bytes)",
            "Sealed per-device in IndexedDB; wrapped copies stored on the server",
            "No — only wrapped copies, never the DEK",
          ],
          [
            "Recovery code",
            "Shown once at sync setup; never stored by Pond",
            "No — never sent",
          ],
          [
            "Passkey PRF output",
            "Derived during the WebAuthn ceremony on-device; never stored",
            "No — only the opaque wrap and PRF salt are stored",
          ],
          [
            "Account info",
            "Server auth database",
            "Yes — email, name, auth method, security log",
          ],
          [
            "Device metadata",
            "Server device-token table",
            "Yes — label, created/last-seen timestamps",
          ],
        ],
      ),
      h2("aes-gcm", "AES-256-GCM on every record"),
      p(
        "Each drop is encrypted on-device with AES-256-GCM using a key derived from the pond key and the board id via HKDF-SHA-256. The record id, updated timestamp, and tombstone flag are authenticated as additional data, so ciphertext cannot be replayed onto another record or pond. Sync uses a server sequence cursor (`changes.seq`) so clock skew cannot silently skip records, deterministic drop IDs from `boardId + canonical URL` let the same URL converge across devices, and deletes sync as minimal tombstones.",
      ),
      h2("key-hierarchy", "Key hierarchy and device keyring"),
      ul(
        "**Pond key (DEK):** 32 random bytes generated when the pond is created or first synced. Drop plaintext is encrypted with a key derived from it.",
        "**Recovery wrap:** the DEK wrapped with a key derived from your recovery code via HKDF-SHA-256, salted and bound to the board id. Stored on the server as an opaque blob.",
        "**Passkey wraps:** one per PRF credential. Each has its own random 32-byte PRF salt and credential id; the PRF output is run through HKDF-SHA-256 to wrap the DEK.",
        "**Device keyring:** each browser generates a non-extractable AES-GCM key in IndexedDB and uses it to seal the DEK locally. The unwrapped DEK is only kept in page memory for the session.",
      ),
      h2("recovery-code", "The recovery code"),
      p(
        "When you set up sync, Pond generates a recovery code from 20 random bytes (160 bits), base32-encoded to 32 characters shown as eight groups of four, like `XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX`. It is shown once in a dialog you must acknowledge, and you can copy it or download it as a text file. It is never stored by Pond or sent to the server.",
      ),
      callout(
        "warning",
        "Lose it and the pond is unrecoverable",
        "The recovery code is the master fallback. If you lose it and cannot use any passkey you added, nobody — including the server operator — can decrypt your pond. Store it in a password manager or offline.",
      ),
      p(
        "A recovery code is treated as key material, not a password: Pond normalizes it and runs it through HKDF-SHA-256 before using it to unwrap the DEK. There is no “reset encryption key” option because a password reset only restores your login; it cannot decrypt your drops.",
      ),
      h2("passkeys", "Passkeys (WebAuthn PRF)"),
      p(
        "You can add passkeys in profile → settings → sync. Pond's passkeys are used purely as a key source: the browser's WebAuthn PRF extension returns a deterministic output for a stored per-credential salt, and Pond derives a wrapping key from it with HKDF-SHA-256. The PRF output, salt result, and DEK never leave the browser. These credentials are separate from Better Auth's sign-in passkeys; there is no server ceremony to verify because a forged assertion cannot produce the PRF output.",
      ),
      p(
        "PRF support varies by browser: Chrome/Edge 116+ and Firefox 139+ desktop support it. Safari and synced passkey providers need device checks. Pond only saves a passkey wrap when the authenticator actually returns PRF output; if it does not, the recovery wrap remains the fallback.",
      ),
      h2("unlocking-new-device", "Unlocking a new browser"),
      steps(
        "Sign in to your account on the new browser. Signing in proves who you are; it does not hand over the pond key.",
        "Open the synced pond. It starts locked because its DEK is not in this browser's keyring.",
        "Unlock with your recovery code, or use a passkey if you added one and the browser supports PRF. Pond tries stored wraps newest first, unwraps the DEK locally, and seals it in this browser's keyring.",
        "Sync downloads ciphertext and decrypts each record locally. The unwrapped DEK stays in memory for the session.",
      ),
      h2("devices-and-revocation", "Devices, tokens, and sign-out"),
      ul(
        "The extension never uses your web session cookie. It receives a revocable, board-scoped device token after [pairing](/docs/pairing). Remove a device in profile → settings → devices to revoke its token immediately.",
        "Removing a device or signing out does not delete drops already cached locally, and signing out leaves your local pond in place.",
        "Deleting the pond from this browser clears only this browser's copy. Deleting your account removes the account, synced pond, history, keys, and connected browsers from the server.",
      ),
      h2("legacy-ponds", "Legacy sync codes"),
      p(
        "Older ponds created with a `pinboard://<boardId>.<syncSecret>` sync code still work. When you sign in, choose **move into my account** in settings to claim the pond: the existing 32-byte sync secret becomes the pond DEK unchanged, so no records need re-encryption, and a fresh recovery code is generated to wrap it. Browsers still using the old sync code stop syncing until they sign in.",
      ),
      h2("what-sync-sends", "What sync sends"),
      ul(
        "Encrypted drop records and tombstones, keyed by pond id and ordered by server sequence.",
        "Opaque wrapped copies of the pond key (recovery and PRF wraps).",
        "Device token metadata and a basic security log of sign-ins and account changes.",
        "Nothing else: no analytics, no ads, and no plaintext page titles, URLs, tags, notes, or embeddings.",
      ),
    ],
  },
  {
    slug: "pairing",
    title: "Pairing & devices",
    navTitle: "Pairing & devices",
    category: "Sync & Security",
    summary:
      "Connect the extension in this browser in one click, send a one-paste pond-pair:// code to another browser, or fall back to a connect code plus your recovery code.",
    updated: DOCS_UPDATED,
    blocks: [
      p(
        "Pairing gives a browser's extension a revocable device token and seals your pond key in that extension's keyring so it can sync. You can connect the same browser in one click, another browser with a single `pond-pair://` code, or fall back to a connect code plus your recovery code.",
      ),
      callout(
        "info",
        "Pairing is for synced account ponds",
        "If you have not signed in yet, the extension still works with a device-only local pond and shares it with the Pond web app in the same browser through the same-origin bridge. Pairing connects the extension to your synced account pond.",
      ),
      h2("one-click-same-browser", "1-click pairing in this browser"),
      p(
        "When the extension is detected on your Pond page and the account pond is unlocked, profile → settings → devices shows **pair this browser’s extension**.",
      ),
      steps(
        "Open profile → settings → devices in the browser where the extension is installed. Unlock the pond first if it shows as locked.",
        "Click **pair this browser’s extension**. Pond creates a one-time connect code and hands it, along with the in-memory pond key, directly to the extension through the same-origin bridge (`pond-web` ↔ `pond-extension`).",
        "The extension redeems the code for a device token, seals the pond key in its own keyring, and starts syncing. The page confirms with “Connected <browser> — syncing now.”",
      ),
      p(
        "Nothing is copied by hand and the pond key never travels to the server. This is the fastest path and the one to use for your main browser.",
      ),
      h2("quick-pair-code", "One-paste quick pair code (another browser)"),
      p(
        "To connect a different browser, choose **connect another browser** in profile → settings → devices. Pond creates a single-paste quick pair code and a QR code for it:",
      ),
      codeBlock(
        "text",
        "pond-pair:// format",
        `pond-pair://<base64url(web origin)>.<connect code>.<pond key>`,
      ),
      p(
        "The code includes the web origin, a one-time connect code, and the pond key. Paste it into the extension's settings under **quick pair code** and press **pair**. The page also renders a QR code of the same string, so you can move the code to another device without retyping it. The extension validates the format, redeems the connect code at `/api/devices/connect/redeem`, and seals the pond key locally.",
      ),
      ul(
        "Works once, for about 10 minutes; the page counts down the remaining time.",
        "Contains your pond key directly. It is never sent to the server, but anyone who gets the string can open the pond — treat it like a password and create a new one if it leaks.",
        "The origin segment must match the extension's dashboard URL; both are `http(s)` origins with no path, query, or fragment.",
      ),
      callout(
        "warning",
        "Handle quick pair codes like passwords",
        "Do not paste a `pond-pair://` code into chat or tickets. It carries your pond key inside the string, and it works once until it expires. Generate a fresh code if you are unsure whether it was used.",
      ),
      h2("connect-code-recovery", "Fallback: connect code + recovery code"),
      p("If the pond is locked, or the other browser cannot use a quick pair code, use the two-field flow:"),
      steps(
        "In profile → settings → devices, create a connect code (or open **use connect code + recovery code separately** under a quick pair code).",
        "In the extension popup, open settings → account and expand **or use connect code + recovery code**.",
        "Set the dashboard URL to your Pond origin if it is not already set, paste the connect code and your recovery code, and press **connect**.",
        "The extension redeems the connect code for a device token, fetches the recovery wraps from `/api/ponds/keys`, and unwraps the pond key locally with your recovery code. The recovery code never leaves the extension. If the recovery code is wrong, the extension stays connected but locked so you can unlock it later.",
      ),
      p(
        "Connect codes are single-use and short-lived (about 10 minutes). If a code expires, create a new one. Pairing also works with a legacy `pinboard://` sync code in the extension's settings for older ponds; see [Encryption & keys](/docs/encryption) for how legacy ponds move into an account.",
      ),
      h2("managing-devices", "Managing devices"),
      table(
        ["Action", "What happens"],
        [
          [
            "View devices",
            "Profile → settings → devices lists active devices with their label, when they connected, and when they were last seen.",
          ],
          [
            "Remove a device",
            "Revokes its token immediately. The extension stops syncing and shows a revoked state; cached drops stay local until you reconnect. A new connect or pair code is required.",
          ],
          [
            "Disconnect in the extension",
            "Settings → account → disconnect calls the server to revoke the token when reachable, forgets the sealed pond key, and keeps cached drops on the device.",
          ],
          [
            "Deleted or expired codes",
            "Hidden after expiry; create a fresh connect or pair code.",
          ],
        ],
      ),
      h2("pairing-troubleshooting", "Troubleshooting"),
      table(
        ["Symptom", "Fix"],
        [
          [
            "“pair this browser’s extension” is missing",
            "Install or reload the extension in this browser, open the pond on its configured dashboard URL, and make sure the pond is unlocked.",
          ],
          [
            "Quick pair code is rejected",
            "Make sure the whole `pond-pair://...` string is pasted, the code has not expired or been used, and the origin matches the extension's dashboard URL. Create a new code.",
          ],
          [
            "Connected but locked",
            "Unlock with the recovery code in the extension's account settings, or disconnect and pair again while the pond is unlocked.",
          ],
          [
            "Extension says access was revoked",
            "Its device was removed. Pair or connect it again from profile → settings → devices.",
          ],
        ],
      ),
      callout(
        "tip",
        "Check the dashboard URL first",
        "If pairing fails with a network error, open the extension popup → settings → account and confirm the dashboard URL is the same origin as the Pond site where you created the code. The bridge only runs on that origin.",
      ),
    ],
  },
  {
    slug: "self-hosting",
    title: "Self-hosting",
    category: "Self-Hosting",
    summary:
      "Deploy Pond's Next.js app and SQLite database on Render with the included render.yaml, set the environment variables, and build the extension against your own URL.",
    updated: DOCS_UPDATED,
    blocks: [
      p(
        "Pond is a Next.js app with a SQLite database and a browser extension built from the same repository. For a personal deployment, run it on a host with a persistent disk. The repo includes a `render.yaml` blueprint that provisions a Render web service, a persistent disk at `/data`, and a health check at `/api/health`.",
      ),
      h2("render-blueprint", "Deploy on Render"),
      p("Create a new Render Blueprint from the repository and let it read `render.yaml`. The service runs:"),
      codeBlock(
        "yaml",
        "render.yaml (excerpt)",
        `services:
  - type: web
    name: pond
    runtime: node
    plan: starter
    numInstances: 1
    autoDeploy: true
    buildCommand: corepack enable && pnpm install --frozen-lockfile && pnpm --filter @pinboard/web build
    startCommand: pnpm --filter @pinboard/web start
    healthCheckPath: /api/health
    disk:
      name: pond-data
      mountPath: /data
      sizeGB: 1`,
      ),
      ul(
        "Keep `numInstances: 1` and mount the disk at `/data`: SQLite via `better-sqlite3` needs a single writer on a persistent disk.",
        "`DATABASE_PATH` points at `/data/pinboard.db`; that file holds accounts, synced ciphertext, wrapped keys, and device tokens. Back it up.",
        "`autoDeploy: true` rebuilds on every push; the prebuild step rebuilds the downloadable extension bundles too.",
        "The `/api/health` endpoint is used by Render's health check.",
      ),
      h2("environment-variables", "Environment variables"),
      p(
        "`render.yaml` declares the variables below. Values marked `sync: false` are entered in the Render dashboard and are never committed.",
      ),
      table(
        ["Variable", "Purpose", "Example / notes"],
        [
          ["`DATABASE_PATH`", "SQLite file on the persistent disk", "`/data/pinboard.db`"],
          [
            "`CORS_ORIGIN`",
            "Allowed origin(s) for API requests",
            "`*` by default; bearer-token auth is used, so tighten it to your extension origins if you like",
          ],
          [
            "`ADMIN_PASSWORD`",
            "Password for the sample `/admin` dashboard",
            "Leave unset to keep `/admin` locked",
          ],
          [
            "`ADMIN_SESSION_SECRET`",
            "Optional cookie signing secret for admin sessions",
            "Long random string",
          ],
          [
            "`BETTER_AUTH_URL`",
            "Public URL of the web app for Better Auth",
            "`https://pond.example.com`",
          ],
          [
            "`BETTER_AUTH_SECRET`",
            "Signing secret for sessions and tokens",
            "32+ random bytes",
          ],
          [
            "`GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`",
            "Optional Google sign-in",
            "Leave blank to disable",
          ],
          [
            "`GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET`",
            "Optional GitHub sign-in",
            "Leave blank to disable",
          ],
          [
            "`RESEND_API_KEY` / `EMAIL_FROM`",
            "Verification and password-reset email via Resend",
            "`Pond <hello@pond.example.com>`",
          ],
          [
            "`WEBAUTHN_RP_ID`",
            "WebAuthn relying party ID",
            "Hostname only, e.g. `pond.example.com` (no scheme or port)",
          ],
          ["`WEBAUTHN_RP_NAME`", "Passkey display name", "`pond`"],
          ["`WEBAUTHN_ORIGIN`", "WebAuthn origin", "`https://pond.example.com`"],
          [
            "`NEXT_PUBLIC_APP_URL`",
            "Public app URL; baked into downloadable extension zips",
            "`https://pond.example.com`",
          ],
          [
            "`NEXT_PUBLIC_CHROME_STORE_URL`, `NEXT_PUBLIC_FIREFOX_STORE_URL`, `NEXT_PUBLIC_EDGE_STORE_URL`",
            "Optional store listing links shown in the app",
            "Rebuild after changing; unset stores fall back to bundled zips",
          ],
          ["`NEXT_TELEMETRY_DISABLED`", "Disables Next.js telemetry", "`1`"],
          ["`NODE_VERSION`", "Node runtime", "`22`"],
        ],
      ),
      callout(
        "info",
        "WebAuthn values must match your domain",
        "Passkeys fail if `WEBAUTHN_RP_ID` does not match the deployed hostname or `WEBAUTHN_ORIGIN` is not the exact scheme + host (and port, if non-default). Set both after Render assigns your final URL.",
      ),
      h2("build-pipeline", "What the build does"),
      p("`pnpm --filter @pinboard/web build` runs two scripts before Next.js builds:"),
      ul(
        "`scripts/fetch-model.mjs` copies ONNX Runtime Web assets into `public/ort/` and downloads the quantized `Xenova/all-MiniLM-L6-v2` files into `public/models/`. Existing files are kept; a failed download only logs a warning so the app still builds and keyword search still works.",
        "`scripts/build-extension.mjs` builds the Chromium and Firefox extensions and writes `pond-chrome.zip`, `pond-firefox.zip`, `pond-firefox.xpi`, `updates.json`, and `version.json` into `public/downloads/`.",
      ),
      p(
        "The origin baked into the extension is resolved in this order: `WXT_PUBLIC_WEB_URL`, then the first non-local value of `NEXT_PUBLIC_APP_URL`, `BETTER_AUTH_URL`, or `RENDER_EXTERNAL_URL`, then a local URL, then `http://localhost:3000`. On Render, `RENDER_EXTERNAL_URL` is set automatically, so the bundled extension points at your deployment.",
      ),
      h2("extension-and-updates", "Extension builds and updates"),
      p("You can also build the extension yourself against any deployed URL:"),
      codeBlock(
        "sh",
        "build extension for your deployment",
        `WXT_PUBLIC_WEB_URL=https://your-dashboard.example pnpm --filter @pinboard/extension build
WXT_PUBLIC_WEB_URL=https://your-dashboard.example pnpm --filter @pinboard/extension build:firefox`,
      ),
      p("Users can install or update the unpacked Chromium build with the deployed app's script endpoints:"),
      codeBlock(
        "sh",
        "install / update from your deployment",
        `curl -fsSL https://your-dashboard.example/api/extension/update.sh | sh`,
      ),
      p(
        "The PowerShell version is served from `/api/extension/update.ps1`. Both scripts default to `~/.pond-extension` (`%USERPROFILE%\\.pond-extension` on Windows) and respect `POND_EXT_DIR`. Firefox builds point their manifest `update_url` at `https://your-dashboard.example/downloads/updates.json` — unless `WXT_AMO_LISTED=1` is set for an AMO-listed build or the URL is local. The updates manifest includes the XPI's SHA-256 hash, version, and `strict_min_version: 109.0`.",
      ),
      h2("local-development", "Run locally"),
      codeBlock(
        "sh",
        "local development",
        `pnpm install
pnpm dev:web      # http://localhost:3000
pnpm dev:extension`,
      ),
      steps(
        "Start the web app and extension dev server in separate terminals (or build the extension with `pnpm --filter @pinboard/extension build`).",
        "Load the dev/unpacked build in `chrome://extensions` (Developer mode → Load unpacked) or `about:debugging#/runtime/this-firefox` (Load Temporary Add-on).",
        "In the web app open profile → settings → devices, create a connect code, then paste it with your recovery code into the extension settings and set the dashboard URL to `http://localhost:3000`.",
        "Drop a page and watch it arrive in the pond. With no account, the local bridge already shares the extension's pond with the web page in the same browser.",
      ),
      h2("operations", "Operations and limits"),
      ul(
        "**Backups:** back up the `/data` disk (at minimum `pinboard.db` and its SQLite journal files). Losing the disk loses synced ciphertext, wrapped keys, and accounts; it does not expose plaintext, because the server never had keys.",
        "**Single user by default:** Pond's sync server is designed for a personal deployment. Do not expose pond creation to untrusted users without adding quotas or a shared secret; the admin route stays locked unless `ADMIN_PASSWORD` is set.",
        "**Sync history is append-only:** fine at personal scale; compact it if you run a larger deployment.",
        "**Rate limits and security headers:** the web app sets HSTS, `nosniff`, frame denial, and a strict referrer policy; auth and device endpoints are rate-limited.",
        "**Storage:** the extension is built with the fixed unpacked key on Chromium so updates keep the same extension ID (`ebhabidddfginapikhckdocmpgldjaog`) and storage; Firefox uses add-on id `pinboard@thesolenoid.space`.",
      ),
      callout(
        "tip",
        "Check the health endpoint",
        "After deploying, open `https://your-dashboard.example/api/health` and verify it returns OK before connecting the extension. Then set the store URLs or rebuild the extension with your final URL.",
      ),
    ],
  },
];

// ---------------------------------------------------------------------------
// Navigation & home sections
// ---------------------------------------------------------------------------

export const DOCS_NAV: DocNavGroup[] = [
  {
    id: "start",
    title: "Start",
    icon: "start",
    items: [
      { slug: "quickstart", title: "Quickstart", href: "/docs/quickstart" },
      { slug: "shortcuts", title: "Keyboard shortcuts", href: "/docs/shortcuts" },
    ],
  },
  {
    id: "capture",
    title: "Capture",
    icon: "capture",
    items: [
      { slug: "extension", title: "Browser extension", href: "/docs/extension" },
      { slug: "x-bookmarks", title: "Import X bookmarks", href: "/docs/x-bookmarks" },
    ],
  },
  {
    id: "find-organize",
    title: "Find & Organize",
    icon: "organize",
    items: [
      { slug: "auto-tagging", title: "Auto-tagging", href: "/docs/auto-tagging" },
      { slug: "search", title: "Search", href: "/docs/search" },
    ],
  },
  {
    id: "sync-security",
    title: "Sync & Security",
    icon: "security",
    items: [
      { slug: "encryption", title: "Encryption & keys", href: "/docs/encryption" },
      { slug: "pairing", title: "Pairing & devices", href: "/docs/pairing" },
    ],
  },
  {
    id: "self-hosting",
    title: "Self-Hosting",
    icon: "server",
    items: [{ slug: "self-hosting", title: "Self-hosting", href: "/docs/self-hosting" }],
  },
];

const homeLink = (label: string, slug: DocSlug): DocHomeLink => ({
  label,
  slug,
  href: `/docs/${slug}`,
});

export const DOCS_HOME_SECTIONS: DocHomeSection[] = [
  {
    id: "capture-recall",
    title: "Capture & recall",
    cards: [
      {
        id: "capture-anywhere",
        icon: "bookmark",
        title: "Save from anywhere",
        description:
          "Drop a page from the toolbar, right-click menu, ⌘⇧S, or paste a link straight into your pond.",
        links: [
          homeLink("Quickstart", "quickstart"),
          homeLink("Browser extension", "extension"),
          homeLink("Keyboard shortcuts", "shortcuts"),
        ],
      },
      {
        id: "auto-tags-card",
        icon: "tags",
        title: "On-device auto-tagging",
        description:
          "Four local layers turn page metadata, URLs, and meaning into tags — plus your own URL rules.",
        links: [
          homeLink("Auto-tagging", "auto-tagging"),
          homeLink("Import X bookmarks", "x-bookmarks"),
        ],
      },
      {
        id: "find-by-meaning",
        icon: "search",
        title: "Find by meaning",
        description:
          "Keyword recall fused with on-device MiniLM embeddings, plus #tag, site:, and is:unread operators.",
        links: [
          homeLink("Search", "search"),
          homeLink("Keyboard shortcuts", "shortcuts"),
        ],
      },
    ],
  },
  {
    id: "sync-self-host",
    title: "Sync & self-host",
    cards: [
      {
        id: "encryption-card",
        icon: "shield",
        title: "Encryption & sync",
        description:
          "Your pond key stays on your device. AES-256-GCM ciphertext syncs; unlock with a recovery code or passkey.",
        links: [
          homeLink("Encryption & keys", "encryption"),
          homeLink("Pairing & devices", "pairing"),
        ],
      },
      {
        id: "pairing-card",
        icon: "key",
        title: "1-click pairing",
        description:
          "Connect this browser's extension in one click, or send a one-paste pond-pair:// code to another browser.",
        links: [homeLink("Pairing & devices", "pairing")],
      },
      {
        id: "self-host-card",
        icon: "server",
        title: "Self-host on Render",
        description:
          "Deploy the web app and SQLite disk with the included render.yaml, then build the extension for your URL.",
        links: [
          homeLink("Self-hosting", "self-hosting"),
          homeLink("Browser extension", "extension"),
        ],
      },
    ],
  },
];

// Keep DOCS_PAGES in the declared slug/nav order so prev/next stays stable.
export const DOCS_PAGES: DocPage[] = DOC_SLUGS.map((slug) => {
  const page = PAGES.find((candidate) => candidate.slug === slug);
  if (!page) throw new Error(`Missing documentation page for slug "${slug}"`);
  return page;
});

export const DOCS_HOME_PATH = "/docs";

// ---------------------------------------------------------------------------
// Lookups
// ---------------------------------------------------------------------------

export const getDocBySlug = (slug: string): DocPage | undefined =>
  DOCS_PAGES.find((page) => page.slug === slug);

export const getDocHref = (slug: DocSlug): string => `${DOCS_HOME_PATH}/${slug}`;

export const getPrevNext = (
  slug: string,
): { prev: DocPage | null; next: DocPage | null } => {
  const index = DOCS_PAGES.findIndex((page) => page.slug === slug);
  if (index === -1) return { prev: null, next: null };
  return {
    prev: index > 0 ? DOCS_PAGES[index - 1] ?? null : null,
    next: index < DOCS_PAGES.length - 1 ? DOCS_PAGES[index + 1] ?? null : null,
  };
};

// ---------------------------------------------------------------------------
// Markdown export
// ---------------------------------------------------------------------------

const fence = (code: string): string => {
  const runs = code.match(/`+/g) ?? [];
  const longest = runs.reduce((max, run) => Math.max(max, run.length), 0);
  return "`".repeat(Math.max(3, longest + 1));
};

const markdownBlock = (block: DocBlock): string => {
  switch (block.type) {
    case "paragraph":
      return block.text;
    case "heading":
      return `${block.level === 2 ? "##" : "###"} ${block.text}`;
    case "callout":
      return `> **${block.title}**\n> ${block.text.replace(/\n/g, "\n> ")}`;
    case "code": {
      const ticks = fence(block.code);
      return `${ticks}${block.language}\n${block.code}\n${ticks}`;
    }
    case "table": {
      const escapeCell = (cell: string) => cell.replace(/\|/g, "\\|");
      const header = `| ${block.headers.map(escapeCell).join(" | ")} |`;
      const divider = `| ${block.headers.map(() => "---").join(" | ")} |`;
      const rows = block.rows.map(
        (row) => `| ${block.headers.map((_, index) => escapeCell(row[index] ?? "")).join(" | ")} |`,
      );
      return [header, divider, ...rows].join("\n");
    }
    case "list":
      return block.items.map((item) => `- ${item}`).join("\n");
    case "steps":
      return block.items.map((item, index) => `${index + 1}. ${item}`).join("\n");
  }
};

/** Clean Markdown for the whole article, including its title and summary. */
export const docToMarkdown = (doc: DocPage): string => {
  const parts = [`# ${doc.title}`, doc.summary, ...doc.blocks.map(markdownBlock)];
  return `${parts.join("\n\n")}\n`;
};

// ---------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------

const stripInline = (value: string): string =>
  value
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/<kbd>([^<]+)<\/kbd>/g, "$1");

const blockPlainText = (block: DocBlock): string => {
  switch (block.type) {
    case "paragraph":
      return stripInline(block.text);
    case "heading":
      return block.text;
    case "callout":
      return `${block.title}. ${stripInline(block.text)}`;
    case "code":
      return block.code;
    case "table":
      return [...block.headers, ...block.rows.flat()].map(stripInline).join(" ");
    case "list":
    case "steps":
      return block.items.map(stripInline).join(" ");
  }
};

type SearchIndexEntry = {
  doc: DocPage;
  order: number;
  titleLower: string;
  summaryLower: string;
  categoryLower: string;
  headings: string[];
  headingsLower: string[];
  bodyParts: string[];
  bodyLower: string;
  searchable: string;
};

const SEARCH_INDEX: SearchIndexEntry[] = DOCS_PAGES.map((doc, order) => {
  const headings = doc.blocks
    .filter((block): block is Extract<DocBlock, { type: "heading" }> => block.type === "heading")
    .map((block) => block.text);
  const bodyParts = doc.blocks.map(blockPlainText).filter((part) => part.trim().length > 0);
  const bodyLower = bodyParts.join(" ").toLowerCase();
  const titleLower = doc.title.toLowerCase();
  const summaryLower = doc.summary.toLowerCase();
  const categoryLower = doc.category.toLowerCase();
  const headingsLower = headings.map((heading) => heading.toLowerCase());
  const searchable = [
    titleLower,
    summaryLower,
    categoryLower,
    doc.slug,
    headingsLower.join(" "),
    bodyLower,
  ].join(" ");
  return {
    doc,
    order,
    titleLower,
    summaryLower,
    categoryLower,
    headings,
    headingsLower,
    bodyParts,
    bodyLower,
    searchable,
  };
});

const countOccurrences = (haystack: string, needle: string): number => {
  if (!needle) return 0;
  let count = 0;
  let index = 0;
  while (count < 8) {
    const found = haystack.indexOf(needle, index);
    if (found === -1) break;
    count += 1;
    index = found + needle.length;
  }
  return count;
};

const excerptFor = (entry: SearchIndexEntry, terms: string[]): string => {
  const first = terms[0] ?? "";
  for (const part of entry.bodyParts) {
    const lower = part.toLowerCase();
    const found = first ? lower.indexOf(first) : -1;
    if (found === -1) continue;
    const collapsed = part.replace(/\s+/g, " ").trim();
    const collapsedLower = collapsed.toLowerCase();
    const at = Math.max(0, collapsedLower.indexOf(first));
    const start = Math.max(0, at - 48);
    const slice = collapsed.slice(start, start + 132).trim();
    return `${start > 0 ? "…" : ""}${slice}${start + 132 < collapsed.length ? "…" : ""}`;
  }
  return entry.doc.summary;
};

/**
 * Ranked documentation search. Every query term must appear in a page's title,
 * summary, category, slug, headings, or body. Title and heading matches weigh
 * most; ties keep the navigation order.
 */
export const searchDocs = (query: string): DocSearchResult[] => {
  const raw = query.trim().toLowerCase();
  if (!raw) return [];
  const terms = raw.split(/\s+/).filter(Boolean);
  if (!terms.length) return [];

  const results: Array<{ result: DocSearchResult; order: number }> = [];

  for (const entry of SEARCH_INDEX) {
    if (!terms.every((term) => entry.searchable.includes(term))) continue;

    let score = 0;

    if (entry.titleLower === raw) score += 80;
    else if (entry.titleLower.startsWith(raw)) score += 30;
    else if (entry.titleLower.includes(raw)) score += 22;

    if (entry.summaryLower.includes(raw)) score += 10;
    if (entry.headingsLower.some((heading) => heading.includes(raw))) score += 10;
    if (entry.bodyLower.includes(raw)) score += 5;

    for (const term of terms) {
      if (entry.titleLower === term) score += 28;
      else if (entry.titleLower.startsWith(term)) score += 16;
      else if (entry.titleLower.includes(term)) score += 12;

      const headingMatches = entry.headingsLower.filter((heading) =>
        heading.includes(term),
      ).length;
      score += Math.min(headingMatches, 3) * 5;

      if (entry.summaryLower.includes(term)) score += 5;
      if (entry.doc.slug.includes(term)) score += 3;
      if (entry.categoryLower.includes(term)) score += 2;

      score += Math.min(countOccurrences(entry.bodyLower, term), 4) * 2;
    }

    const matchedHeadings = entry.headings
      .filter((heading) => terms.some((term) => heading.toLowerCase().includes(term)))
      .slice(0, 3);

    results.push({
      order: entry.order,
      result: {
        slug: entry.doc.slug,
        title: entry.doc.title,
        description: entry.doc.summary,
        href: getDocHref(entry.doc.slug),
        category: entry.doc.category,
        score,
        excerpt: excerptFor(entry, terms),
        matchedHeadings,
      },
    });
  }

  return results
    .sort((a, b) => b.result.score - a.result.score || a.order - b.order)
    .map(({ result }) => result);
};
