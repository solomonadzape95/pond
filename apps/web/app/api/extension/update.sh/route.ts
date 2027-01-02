import { options } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SPEC_ORIGIN = "__ORIGIN__";

const parseOrigin = (raw: string | undefined): string | null => {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url.origin;
  } catch {
    return null;
  }
};

const resolveOrigin = (request: Request): string => {
  for (const value of [
    process.env.NEXT_PUBLIC_APP_URL,
    process.env.BETTER_AUTH_URL,
    process.env.RENDER_EXTERNAL_URL,
  ]) {
    const origin = parseOrigin(value);
    if (origin) return origin;
  }
  return parseOrigin(request.url) ?? "http://localhost:3000";
};

const scriptFor = (origin: string): string =>
  `#!/usr/bin/env sh
set -eu

ORIGIN="${SPEC_ORIGIN}"
ZIP_URL="$ORIGIN/downloads/pond-chrome.zip"
DIR="\${POND_EXT_DIR:-$HOME/.pond-extension}"

usage() {
  echo "usage: $0 [--dir <path>]"
  echo "installs or updates the pond extension in $DIR (default: ~/.pond-extension)"
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    --dir)
      if [ "$#" -lt 2 ] || [ -z "$2" ]; then
        echo "error: --dir needs a path" >&2
        usage >&2
        exit 2
      fi
      DIR="$2"
      shift 2
      ;;
    --dir=*)
      DIR="\${1#--dir=}"
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "error: unknown argument: $1" >&2
      usage >&2
      exit 2
      ;;
  esac
done

case "$DIR" in
  "~") DIR="$HOME" ;;
  "~/"*) DIR="$HOME/\${DIR#\\~/}" ;;
esac
DIR="\${DIR%/}"
if [ -z "$DIR" ] || [ "$DIR" = "/" ] || [ "$DIR" = "$HOME" ]; then
  echo "error: refusing to replace files in '$DIR'" >&2
  exit 1
fi

TMP="$(mktemp -d 2>/dev/null || mktemp -d -t pond-ext)"
cleanup() { rm -rf "$TMP"; }
trap cleanup EXIT

echo "downloading pond extension from $ZIP_URL"
curl -fsSL "$ZIP_URL" -o "$TMP/pond-chrome.zip"
mkdir -p "$TMP/unpacked"
unzip -oq "$TMP/pond-chrome.zip" -d "$TMP/unpacked"

if [ ! -f "$TMP/unpacked/manifest.json" ]; then
  echo "error: manifest.json missing from downloaded zip" >&2
  exit 1
fi

mkdir -p "$DIR"
# Keep $DIR itself (stable extension ID and storage); clear stale hashed dirs & files.
rm -rf "$DIR/chunks" "$DIR/assets"
for entry in "$DIR"/* "$DIR"/.[!.]* "$DIR"/..?*; do
  if [ -e "$entry" ] || [ -L "$entry" ]; then
    rm -rf "$entry"
  fi
done
cp -R "$TMP/unpacked/." "$DIR/"

VERSION="$(sed -n 's/.*"version"[[:space:]]*:[[:space:]]*"\\([^"]*\\)".*/\\1/p' "$DIR/manifest.json" | head -n 1)"
if [ -z "$VERSION" ]; then
  VERSION="unknown"
fi
echo "pond extension v$VERSION installed in $DIR"

# Automatically reload in Ardia when its CLI is available.
ARDIA=""
if command -v ardia >/dev/null 2>&1; then
  ARDIA="$(command -v ardia)"
elif [ -x "$HOME/.local/bin/ardia" ]; then
  ARDIA="$HOME/.local/bin/ardia"
fi

RELOADED=0
if [ -n "$ARDIA" ]; then
  if "$ARDIA" call extensions.reload -p id=ebhabidddfginapikhckdocmpgldjaog >/dev/null 2>&1; then
    RELOADED=1
    echo "reloaded pond in Ardia."
  fi
fi

# Point installed Chromium browsers at their extensions page for reload/first install.
BROWSERS=""
add_browser() {
  if [ -z "$BROWSERS" ]; then
    BROWSERS="$1|$2"
  else
    BROWSERS="$BROWSERS
$1|$2"
  fi
}

OS="$(uname -s 2>/dev/null || echo unknown)"
if [ "$OS" = "Darwin" ]; then
  if [ -d "/Applications/Google Chrome.app" ] || [ -d "$HOME/Applications/Google Chrome.app" ]; then
    add_browser "Chrome" "chrome://extensions"
  fi
  if [ -d "/Applications/Brave Browser.app" ] || [ -d "$HOME/Applications/Brave Browser.app" ]; then
    add_browser "Brave" "brave://extensions"
  fi
  if [ -d "/Applications/Arc.app" ] || [ -d "$HOME/Applications/Arc.app" ]; then
    add_browser "Arc" "arc://extensions"
  fi
  if [ -d "/Applications/Microsoft Edge.app" ] || [ -d "$HOME/Applications/Microsoft Edge.app" ]; then
    add_browser "Edge" "edge://extensions"
  fi
  if [ -d "/Applications/Vivaldi.app" ] || [ -d "$HOME/Applications/Vivaldi.app" ]; then
    add_browser "Vivaldi" "vivaldi://extensions"
  fi
elif [ "$OS" = "Linux" ]; then
  if command -v google-chrome >/dev/null 2>&1 || command -v google-chrome-stable >/dev/null 2>&1; then
    add_browser "Chrome" "chrome://extensions"
  fi
  if command -v brave-browser >/dev/null 2>&1 || command -v brave-browser-stable >/dev/null 2>&1; then
    add_browser "Brave" "brave://extensions"
  fi
  if command -v microsoft-edge >/dev/null 2>&1 || command -v microsoft-edge-stable >/dev/null 2>&1; then
    add_browser "Edge" "edge://extensions"
  fi
  if command -v vivaldi >/dev/null 2>&1 || command -v vivaldi-stable >/dev/null 2>&1; then
    add_browser "Vivaldi" "vivaldi://extensions"
  fi
fi

if [ -n "$BROWSERS" ]; then
  echo ""
  echo "Chromium browser extensions pages:"
  printf '%s\\n' "$BROWSERS" | while IFS='|' read -r label url; do
    echo "  $label: $url"
  done
  if [ "$RELOADED" = "1" ]; then
    echo "For other browsers: reload pond there (first time: Developer mode -> Load unpacked -> $DIR)."
  else
    echo "Reload pond there (first time: Developer mode -> Load unpacked -> $DIR)."
  fi
else
  echo ""
  echo "Open your Chromium browser's extensions page (chrome://extensions, brave://extensions, edge://extensions)."
  echo "Reload pond there (first time: Developer mode -> Load unpacked -> $DIR)."
fi
`.replace(SPEC_ORIGIN, origin);

export const GET = (request: Request) =>
  new Response(scriptFor(resolveOrigin(request)), {
    status: 200,
    headers: {
      "content-type": "text/x-shellscript; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });

export const OPTIONS = () => options();
