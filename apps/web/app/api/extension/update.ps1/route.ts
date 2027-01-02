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
  `$ErrorActionPreference = "Stop"

$Origin = "${SPEC_ORIGIN}"
$ExtensionId = "ebhabidddfginapikhckdocmpgldjaog"
$ZipUrl = "$Origin/downloads/pond-chrome.zip"
$Dir = if ($env:POND_EXT_DIR) { $env:POND_EXT_DIR } else { Join-Path $env:USERPROFILE ".pond-extension" }

$Tmp = Join-Path ([System.IO.Path]::GetTempPath()) ("pond-ext-" + [System.Guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Path $Tmp -Force | Out-Null
try {
  $Zip = Join-Path $Tmp "pond-chrome.zip"
  $Unpacked = Join-Path $Tmp "unpacked"
  Write-Host "downloading pond extension from $ZipUrl"
  Invoke-WebRequest -Uri $ZipUrl -OutFile $Zip -UseBasicParsing
  Expand-Archive -Path $Zip -DestinationPath $Unpacked -Force

  $Manifest = Join-Path $Unpacked "manifest.json"
  if (-not (Test-Path -LiteralPath $Manifest)) {
    throw "manifest.json missing from downloaded zip"
  }

  New-Item -ItemType Directory -Path $Dir -Force | Out-Null
  # Keep $Dir itself (stable extension ID and storage); clear stale hashed dirs & files.
  Remove-Item -LiteralPath (Join-Path $Dir "chunks") -Recurse -Force -ErrorAction SilentlyContinue
  Remove-Item -LiteralPath (Join-Path $Dir "assets") -Recurse -Force -ErrorAction SilentlyContinue
  Get-ChildItem -LiteralPath $Dir -Force | Remove-Item -Recurse -Force
  Copy-Item -Path (Join-Path $Unpacked "*") -Destination $Dir -Recurse -Force

  $Version = (Get-Content -LiteralPath (Join-Path $Dir "manifest.json") -Raw | ConvertFrom-Json).version
  if (-not $Version) { $Version = "unknown" }
  Write-Host "pond extension v$Version installed in $Dir"
} finally {
  Remove-Item -LiteralPath $Tmp -Recurse -Force -ErrorAction SilentlyContinue
}

# Automatically reload in Ardia when its CLI is available.
$Ardia = $null
$ArdiaCommand = Get-Command ardia -ErrorAction SilentlyContinue
if ($ArdiaCommand) {
  $Ardia = $ArdiaCommand.Source
} else {
  foreach ($Candidate in @(
    (Join-Path $env:USERPROFILE ".local\\bin\\ardia.exe"),
    (Join-Path $env:USERPROFILE ".local\\bin\\ardia.cmd")
  )) {
    if (Test-Path -LiteralPath $Candidate) {
      $Ardia = $Candidate
      break
    }
  }
}
$Reloaded = $false
if ($Ardia) {
  try {
    & $Ardia call extensions.reload -p "id=$ExtensionId" | Out-Null
    $Reloaded = $true
    Write-Host "reloaded pond in Ardia."
  } catch {
    # Ardia may not be running or the extension may not be loaded yet.
  }
}

Write-Host ""
Write-Host "Open your browser's extensions page to reload pond:"
Write-Host "  Chrome   chrome://extensions"
Write-Host "  Edge     edge://extensions"
Write-Host "  Brave    brave://extensions"
Write-Host "  Arc      arc://extensions"
Write-Host "  Vivaldi  vivaldi://extensions"
if ($Reloaded) {
  Write-Host "For other browsers: reload pond there (first time: Developer mode -> Load unpacked -> $Dir)."
} else {
  Write-Host "Reload pond there (first time: Developer mode -> Load unpacked -> $Dir)."
}
`.replace(SPEC_ORIGIN, origin);

export const GET = (request: Request) =>
  new Response(scriptFor(resolveOrigin(request)), {
    status: 200,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });

export const OPTIONS = () => options();
