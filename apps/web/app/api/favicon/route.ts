export const runtime = "nodejs";

const DOMAIN_PATTERN =
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

const BLOCKED_SUFFIXES = [".localhost", ".local", ".internal", ".lan", ".home.arpa"] as const;
const NUMERIC_LABEL = /^\d+$/;

const MAX_ICON_BYTES = 256 * 1024;
const FETCH_TIMEOUT_MS = 4000;
const CACHE_CONTROL = "public, max-age=604800, stale-while-revalidate=86400";

type IconSource = {
  url: string;
  allowOctetStream: boolean;
};

type IconPayload = {
  bytes: ArrayBuffer;
  contentType: string;
};

const isPublicDomain = (value: string): boolean => {
  if (!value || value.length > 253) return false;
  if (!DOMAIN_PATTERN.test(value)) return false;
  if (value === "localhost") return false;
  if (BLOCKED_SUFFIXES.some((suffix) => value.endsWith(suffix))) return false;

  const labels = value.split(".");
  // Reject IPv4 literals such as 127.0.0.1 and numeric TLDs; no public TLD is all digits.
  if (labels.every((label) => NUMERIC_LABEL.test(label))) return false;
  if (NUMERIC_LABEL.test(labels[labels.length - 1] ?? "")) return false;

  return true;
};

const iconSources = (domain: string): readonly IconSource[] => [
  {
    url: `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=64`,
    allowOctetStream: false,
  },
  {
    url: `https://icons.duckduckgo.com/ip3/${encodeURIComponent(domain)}.ico`,
    allowOctetStream: true,
  },
];

const fetchIcon = async (source: IconSource): Promise<IconPayload | null> => {
  try {
    const response = await fetch(source.url, {
      redirect: "follow",
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: { accept: "image/*,*/*;q=0.8" },
    });

    if (!response.ok) {
      void response.body?.cancel().catch(() => undefined);
      return null;
    }

    const rawType = response.headers.get("content-type") ?? "";
    const contentType = rawType.split(";")[0]?.trim().toLowerCase() ?? "";
    const isImage = contentType.startsWith("image/");
    const isOctetStream = contentType === "application/octet-stream";
    if (!isImage && !(source.allowOctetStream && isOctetStream)) {
      void response.body?.cancel().catch(() => undefined);
      return null;
    }

    const declaredLength = Number(response.headers.get("content-length"));
    if (Number.isFinite(declaredLength) && declaredLength > MAX_ICON_BYTES) {
      void response.body?.cancel().catch(() => undefined);
      return null;
    }

    const bytes = await response.arrayBuffer();
    if (bytes.byteLength === 0 || bytes.byteLength > MAX_ICON_BYTES) return null;

    return {
      bytes,
      contentType: isImage ? contentType : "image/x-icon",
    };
  } catch {
    return null;
  }
};

export const GET = async (request: Request): Promise<Response> => {
  const domain = new URL(request.url).searchParams.get("domain") ?? "";

  if (!isPublicDomain(domain)) {
    return Response.json(
      { error: "invalid domain" },
      { status: 400, headers: { "cache-control": "no-store" } },
    );
  }

  for (const source of iconSources(domain)) {
    const icon = await fetchIcon(source);
    if (!icon) continue;

    return new Response(icon.bytes, {
      status: 200,
      headers: {
        "content-type": icon.contentType,
        "content-length": String(icon.bytes.byteLength),
        "cache-control": CACHE_CONTROL,
        "x-content-type-options": "nosniff",
      },
    });
  }

  return new Response(null, { status: 404, headers: { "cache-control": "no-store" } });
};
