import type { Pin } from "./types";

export type ImportedBookmark = {
  url: string;
  title: string;
  description?: string;
  note?: string;
  tags: string[];
  unread?: boolean;
  archived?: boolean;
  selection?: string;
  image?: string;
  favicon?: string;
  createdAt?: number;
};

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

const decodeEntities = (value: string): string =>
  value.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]+);/gi, (match, entity: string) => {
    if (entity[0] === "#") {
      const isHex = entity[1] === "x" || entity[1] === "X";
      const code = isHex ? parseInt(entity.slice(2), 16) : parseInt(entity.slice(1), 10);
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return match;
      try {
        return String.fromCodePoint(code);
      } catch {
        return match;
      }
    }
    const named = NAMED_ENTITIES[entity.toLowerCase()];
    return named !== undefined ? named : match;
  });

const cleanText = (html: string): string =>
  decodeEntities(html.replace(/<[^>]*>/g, " "))
    .replace(/\s+/g, " ")
    .trim();

const normalizeTag = (value: string): string => value.trim().toLowerCase().replace(/\s+/g, " ");

const normalizeTags = (tags: readonly string[]): string[] => {
  const result: string[] = [];
  const seen = new Set<string>();
  for (const raw of tags) {
    const tag = normalizeTag(raw);
    if (!tag || seen.has(tag)) continue;
    seen.add(tag);
    result.push(tag);
  }
  return result;
};

const parseAttributes = (source: string): Record<string, string> => {
  const attrs: Record<string, string> = {};
  const re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(source)) !== null) {
    const name = match[1]!.toLowerCase();
    attrs[name] = match[2] ?? match[3] ?? match[4] ?? "";
  }
  return attrs;
};

const parseAddDate = (value: string | undefined): number | undefined => {
  if (!value) return undefined;
  const numeric = Number(value.trim());
  if (!Number.isFinite(numeric) || numeric <= 0) return undefined;
  return numeric > 1e12 ? Math.trunc(numeric) : Math.trunc(numeric * 1000);
};

const isHttpUrl = (value: string): boolean => {
  if (!/^https?:\/\//i.test(value)) return false;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
};

const BOILERPLATE_FOLDERS = new Set([
  "bookmarks bar",
  "bookmarks menu",
  "bookmarks toolbar",
  "other bookmarks",
  "mobile bookmarks",
  "favorites",
  "favorites bar",
  "unfiled bookmarks",
  "unsorted bookmarks",
  "reading list",
]);

const READING_LIST_FOLDER = "reading list";

/**
 * Parses Netscape Bookmark HTML as exported by browsers, Linkding, Pinboard,
 * Raindrop and Pocket. Does not rely on DOM APIs so it runs anywhere.
 */
export const parseNetscapeHtml = (
  html: string,
  options?: { folderAsTag?: boolean },
): ImportedBookmark[] => {
  const folderAsTag = options?.folderAsTag ?? true;
  const bookmarks: ImportedBookmark[] = [];
  const folderStack: Array<string | null> = [];
  let pendingFolder: string | null = null;
  let lastBookmark: ImportedBookmark | null = null;

  const tokenRe =
    /<h3\b[^>]*>([\s\S]*?)<\/h3\s*>|<\/dl\s*>|<dl\b[^>]*>|<a\b([^>]*)>([\s\S]*?)<\/a\s*>|<dd\b[^>]*>([\s\S]*?)(?=<dt\b|<dl\b|<\/dl\b|<\/body\b|$)/gi;

  let match: RegExpExecArray | null;
  while ((match = tokenRe.exec(html)) !== null) {
    const token = match[0];
    const lowerToken = token.toLowerCase();

    if (match[1] !== undefined) {
      pendingFolder = cleanText(match[1]);
      lastBookmark = null;
      continue;
    }

    if (lowerToken.startsWith("</dl")) {
      folderStack.pop();
      lastBookmark = null;
      continue;
    }

    if (lowerToken.startsWith("<dl")) {
      folderStack.push(pendingFolder);
      pendingFolder = null;
      lastBookmark = null;
      continue;
    }

    if (match[2] !== undefined) {
      const attrs = parseAttributes(match[2]);
      const href = decodeEntities(attrs.href ?? "").trim();
      if (!isHttpUrl(href)) {
        lastBookmark = null;
        continue;
      }

      const title = cleanText(match[3] ?? "") || href;
      let unread = attrs.toread === "1" || attrs.toread?.toLowerCase() === "true";
      if (attrs.unread === "1" || attrs.unread?.toLowerCase() === "true") unread = true;

      const folderTags: string[] = [];
      for (const folder of folderStack) {
        if (!folder) continue;
        const normalizedFolder = normalizeTag(folder);
        if (!normalizedFolder) continue;
        if (normalizedFolder === READING_LIST_FOLDER) {
          unread = true;
          continue;
        }
        if (BOILERPLATE_FOLDERS.has(normalizedFolder)) continue;
        if (folderAsTag) folderTags.push(folder);
      }

      const attrTags = attrs.tags ? decodeEntities(attrs.tags).split(",") : [];
      const tags = normalizeTags([...attrTags, ...folderTags]);
      const bookmark: ImportedBookmark = { url: href, title, tags };
      const createdAt = parseAddDate(attrs.add_date);
      if (createdAt !== undefined) bookmark.createdAt = createdAt;

      if (attrs.toread === "1" || attrs.toread?.toLowerCase() === "true") bookmark.unread = true;
      else if (attrs.unread === "1" || attrs.unread?.toLowerCase() === "true") bookmark.unread = true;
      else if (unread) bookmark.unread = true;

      bookmarks.push(bookmark);
      lastBookmark = bookmark;
      continue;
    }

    // <DD> description follows the link it belongs to.
    if (lastBookmark) {
      const description = cleanText(match[4] ?? "");
      if (description) lastBookmark.description = description;
      lastBookmark = null;
    }
  }

  return bookmarks;
};

const escapeHtml = (value: string): string =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

/**
 * Serializes pins to a Netscape bookmark file. Deleted pins are skipped.
 */
export const exportNetscapeHtml = (
  pins: Array<
    Pick<Pin, "url" | "title" | "description" | "note" | "tags" | "createdAt"> & {
      unread?: boolean;
      deleted?: boolean;
    }
  >,
): string => {
  const lines: string[] = [
    "<!DOCTYPE NETSCAPE-Bookmark-file-1>",
    "<!-- This is an automatically generated file.",
    "     It will be read and overwritten.",
    "     DO NOT EDIT! -->",
    '<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">',
    "<TITLE>Bookmarks</TITLE>",
    "<H1>Bookmarks</H1>",
    "<DL><p>",
  ];

  for (const pin of pins) {
    if (pin.deleted) continue;

    const createdAt = Number.isFinite(pin.createdAt) ? Math.max(0, Math.floor(pin.createdAt / 1000)) : 0;
    const tags = normalizeTags(pin.tags ?? []);
    const attrs = [
      `HREF="${escapeHtml(pin.url)}"`,
      `ADD_DATE="${createdAt}"`,
      ...(tags.length > 0 ? [`TAGS="${escapeHtml(tags.join(","))}"`] : []),
      ...(pin.unread ? ['TOREAD="1"'] : []),
    ];

    const title = pin.title || pin.url;
    lines.push(`    <DT><A ${attrs.join(" ")}>${escapeHtml(title)}</A>`);

    const parts = [pin.description?.trim(), pin.note?.trim()].filter(
      (part): part is string => Boolean(part),
    );
    if (parts.length > 0) {
      lines.push(`    <DD>${escapeHtml(parts.join("\n\n"))}`);
    }
  }

  lines.push("</DL><p>");
  return `${lines.join("\n")}\n`;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const optionalString = (value: unknown): string | undefined =>
  typeof value === "string" && value.length > 0 ? value : undefined;

/**
 * Parses a Pond JSON export (`{ version: 1, pins: [...] }` or a bare array).
 */
export const parsePondExportJson = (raw: string): ImportedBookmark[] => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Invalid Pond export JSON: ${message}`);
  }

  let entries: unknown[];
  if (Array.isArray(parsed)) {
    entries = parsed;
  } else if (isRecord(parsed)) {
    if ("version" in parsed && parsed.version !== 1) {
      throw new Error(`Unsupported Pond export version: ${String(parsed.version)}`);
    }
    if (!Array.isArray(parsed.pins)) {
      throw new Error(
        "Unrecognized Pond export structure: expected a JSON array of pins or an object with a pins array",
      );
    }
    entries = parsed.pins;
  } else {
    throw new Error(
      "Unrecognized Pond export structure: expected a JSON array of pins or an object with a pins array",
    );
  }

  const bookmarks: ImportedBookmark[] = [];
  for (const entry of entries) {
    if (!isRecord(entry)) continue;
    const url = typeof entry.url === "string" ? entry.url.trim() : "";
    if (!isHttpUrl(url)) continue;

    let rawTags: string[] = [];
    if (Array.isArray(entry.tags)) {
      rawTags = entry.tags.filter((tag): tag is string => typeof tag === "string");
    } else if (typeof entry.tags === "string") {
      rawTags = entry.tags.split(",");
    }

    const bookmark: ImportedBookmark = {
      url,
      title: typeof entry.title === "string" ? entry.title : "",
      tags: normalizeTags(rawTags),
    };

    const description = optionalString(entry.description);
    if (description !== undefined) bookmark.description = description;
    const note = optionalString(entry.note);
    if (note !== undefined) bookmark.note = note;
    const selection = optionalString(entry.selection);
    if (selection !== undefined) bookmark.selection = selection;
    const image = optionalString(entry.image);
    if (image !== undefined) bookmark.image = image;
    const favicon = optionalString(entry.favicon);
    if (favicon !== undefined) bookmark.favicon = favicon;
    if (entry.unread === true) bookmark.unread = true;
    if (entry.archived === true) bookmark.archived = true;
    if (typeof entry.createdAt === "number" && Number.isFinite(entry.createdAt)) {
      bookmark.createdAt = entry.createdAt;
    }

    bookmarks.push(bookmark);
  }

  return bookmarks;
};

export const detectAndParseBookmarks = (
  content: string,
  filename?: string,
): { format: "netscape-html" | "pond-json"; bookmarks: ImportedBookmark[] } => {
  const lowerName = (filename ?? "").toLowerCase();
  const trimmed = content.trimStart();
  const looksLikeJson = trimmed.startsWith("{") || trimmed.startsWith("[");

  let format: "netscape-html" | "pond-json";
  if (lowerName.endsWith(".json")) format = "pond-json";
  else if (lowerName.endsWith(".html") || lowerName.endsWith(".htm")) format = "netscape-html";
  else format = looksLikeJson ? "pond-json" : "netscape-html";

  const bookmarks =
    format === "pond-json" ? parsePondExportJson(content) : parseNetscapeHtml(content);
  return { format, bookmarks };
};
