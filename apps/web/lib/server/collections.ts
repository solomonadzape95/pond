import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { getDb } from "./db";
import { HttpError } from "./http";

export type SharedCollectionItem = {
  url: string;
  title: string;
  domain: string;
  description?: string;
  tags: string[];
  note?: string;
  favicon?: string;
};

export type SharedCollection = {
  id: string;
  title: string;
  description: string;
  tags: string[];
  items: SharedCollectionItem[];
  itemCount: number;
  createdAt: number;
  updatedAt: number;
};

export type CollectionManageAuth = {
  manageToken?: string | null;
  userId?: string | null;
};

export const COLLECTION_TOKEN_PREFIX = "pond_col_";
export const COLLECTION_TOKEN_SALT = "pond-collection:";
export const MAX_COLLECTION_PAYLOAD_BYTES = 512 * 1024;
export const MAX_COLLECTION_TITLE_LENGTH = 120;
export const MAX_COLLECTION_DESCRIPTION_LENGTH = 400;
export const MAX_COLLECTION_TAGS = 24;
export const MAX_COLLECTION_TAG_LENGTH = 48;
export const MAX_COLLECTION_ITEMS = 500;
export const MAX_ITEM_TITLE_LENGTH = 200;
export const MAX_ITEM_DOMAIN_LENGTH = 255;
export const MAX_ITEM_DESCRIPTION_LENGTH = 300;
export const MAX_ITEM_NOTE_LENGTH = 600;
export const MAX_ITEM_TAGS = 12;
export const MAX_FAVICON_LENGTH = 2048;

const COLLECTION_ID_PATTERN = /^[A-Za-z0-9_-]{10,24}$/;
const COLLECTION_FIELDS = new Set(["title", "description", "tags", "items"]);

type SharedCollectionRow = {
  id: string;
  owner_user_id: string | null;
  manage_token_hash: string;
  title: string;
  description: string;
  tags_json: string;
  items_json: string;
  created_at: number;
  updated_at: number;
};

type ValidatedCollectionInput = {
  title: string;
  description: string;
  tags: string[];
  items: SharedCollectionItem[];
};

const ROW_COLUMNS = `id, owner_user_id, manage_token_hash, title, description, tags_json, items_json, created_at, updated_at`;

/** Same domain-separated hash used when checking `X-Collection-Token`. */
export const hashManageToken = (token: string): string =>
  createHash("sha256").update(`${COLLECTION_TOKEN_SALT}${token}`).digest("base64url");

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const assertPayloadSize = (input: unknown): void => {
  let serialized: string | undefined;
  try {
    serialized = JSON.stringify(input);
  } catch {
    throw new HttpError(400, "invalid collection");
  }
  if (serialized && Buffer.byteLength(serialized, "utf8") > MAX_COLLECTION_PAYLOAD_BYTES) {
    throw new HttpError(413, "payload too large");
  }
};

const assertKnownFields = (input: Record<string, unknown>): void => {
  for (const key of Object.keys(input)) {
    if (!COLLECTION_FIELDS.has(key)) {
      throw new HttpError(400, `unknown field: ${key}`);
    }
  }
};

const normalizeTag = (raw: string): string =>
  raw
    .trim()
    .toLowerCase()
    .replace(/^#+/, "")
    .replace(/\s+/g, " ")
    .trim();

export const normalizeCollectionTags = (value: unknown, field = "tags"): string[] => {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new HttpError(400, `${field} must be an array`);
  if (value.length > MAX_COLLECTION_TAGS) {
    throw new HttpError(400, `at most ${MAX_COLLECTION_TAGS} tags are allowed`);
  }

  const tags: string[] = [];
  const seen = new Set<string>();
  for (const entry of value) {
    if (typeof entry !== "string") throw new HttpError(400, `${field} must contain strings`);
    const tag = normalizeTag(entry);
    if (!tag) continue;
    if (tag.length > MAX_COLLECTION_TAG_LENGTH) {
      throw new HttpError(400, `tags must be at most ${MAX_COLLECTION_TAG_LENGTH} characters`);
    }
    if (seen.has(tag)) continue;
    seen.add(tag);
    tags.push(tag);
  }
  return tags;
};

const sanitizeItemTags = (value: unknown): string[] => {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new HttpError(400, "item tags must be an array");

  const tags: string[] = [];
  const seen = new Set<string>();
  for (const entry of value) {
    if (typeof entry !== "string") throw new HttpError(400, "item tags must contain strings");
    const tag = normalizeTag(entry).slice(0, MAX_COLLECTION_TAG_LENGTH);
    if (!tag || seen.has(tag)) continue;
    seen.add(tag);
    tags.push(tag);
    if (tags.length >= MAX_ITEM_TAGS) break;
  }
  return tags;
};

const clampText = (value: string, max: number): string => {
  const trimmed = value.trim();
  return trimmed.length > max ? trimmed.slice(0, max).trimEnd() : trimmed;
};

const parseHttpUrl = (raw: string): { url: string; hostname: string } | null => {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return { url: trimmed, hostname: parsed.hostname };
  } catch {
    return null;
  }
};

const validateTitle = (value: unknown): string => {
  if (typeof value !== "string") throw new HttpError(400, "title is required");
  const title = value.trim();
  if (!title) throw new HttpError(400, "title is required");
  if (title.length > MAX_COLLECTION_TITLE_LENGTH) {
    throw new HttpError(400, `title must be at most ${MAX_COLLECTION_TITLE_LENGTH} characters`);
  }
  return title;
};

const validateDescription = (value: unknown): string => {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") throw new HttpError(400, "description must be a string");
  const description = value.trim();
  if (description.length > MAX_COLLECTION_DESCRIPTION_LENGTH) {
    throw new HttpError(
      400,
      `description must be at most ${MAX_COLLECTION_DESCRIPTION_LENGTH} characters`,
    );
  }
  return description;
};

const sanitizeItem = (raw: unknown, index: number): SharedCollectionItem => {
  if (!isRecord(raw)) throw new HttpError(400, `item ${index + 1} is invalid`);
  if (typeof raw.url !== "string") throw new HttpError(400, `item ${index + 1} needs a url`);
  const parsed = parseHttpUrl(raw.url);
  if (!parsed) {
    throw new HttpError(400, "only http and https links can be shared");
  }

  const rawDomain = typeof raw.domain === "string" ? raw.domain.trim().toLowerCase() : "";
  const domain = clampText(rawDomain || parsed.hostname, MAX_ITEM_DOMAIN_LENGTH) || parsed.hostname;
  const rawTitle = typeof raw.title === "string" ? clampText(raw.title, MAX_ITEM_TITLE_LENGTH) : "";

  const item: SharedCollectionItem = {
    url: parsed.url,
    title: rawTitle || domain,
    domain,
    tags: sanitizeItemTags(raw.tags),
  };

  if (typeof raw.description === "string") {
    const description = clampText(raw.description, MAX_ITEM_DESCRIPTION_LENGTH);
    if (description) item.description = description;
  }
  if (typeof raw.note === "string") {
    const note = clampText(raw.note, MAX_ITEM_NOTE_LENGTH);
    if (note) item.note = note;
  }
  if (typeof raw.favicon === "string") {
    const favicon = raw.favicon.trim();
    if (favicon && favicon.length <= MAX_FAVICON_LENGTH && parseHttpUrl(favicon)) {
      item.favicon = favicon;
    }
  }
  return item;
};

const sanitizeItems = (value: unknown): SharedCollectionItem[] => {
  if (!Array.isArray(value)) throw new HttpError(400, "items must be an array");
  if (value.length === 0) throw new HttpError(400, "a collection needs at least one link");
  if (value.length > MAX_COLLECTION_ITEMS) {
    throw new HttpError(400, `a collection can hold at most ${MAX_COLLECTION_ITEMS} links`);
  }
  return value.map((item, index) => sanitizeItem(item, index));
};

const validateCreateInput = (input: unknown): ValidatedCollectionInput => {
  assertPayloadSize(input);
  if (!isRecord(input)) throw new HttpError(400, "invalid collection");
  assertKnownFields(input);
  return {
    title: validateTitle(input.title),
    description: validateDescription(input.description),
    tags: normalizeCollectionTags(input.tags),
    items: sanitizeItems(input.items),
  };
};

const validatePatchInput = (input: unknown): Partial<ValidatedCollectionInput> => {
  assertPayloadSize(input);
  if (!isRecord(input)) throw new HttpError(400, "invalid collection");
  assertKnownFields(input);

  const patch: Partial<ValidatedCollectionInput> = {};
  if ("title" in input) patch.title = validateTitle(input.title);
  if ("description" in input) patch.description = validateDescription(input.description);
  if ("tags" in input) patch.tags = normalizeCollectionTags(input.tags);
  if ("items" in input) patch.items = sanitizeItems(input.items);
  return patch;
};

const parseJsonArray = <T>(raw: string): T[] => {
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
};

const rowToCollection = (row: SharedCollectionRow): SharedCollection => {
  const items = parseJsonArray<SharedCollectionItem>(row.items_json);
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    tags: parseJsonArray<string>(row.tags_json),
    items,
    itemCount: items.length,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
};

const getRow = (id: string): SharedCollectionRow | undefined => {
  if (!COLLECTION_ID_PATTERN.test(id)) return undefined;
  return getDb()
    .prepare(`SELECT ${ROW_COLUMNS} FROM shared_collections WHERE id = ?`)
    .get(id) as SharedCollectionRow | undefined;
};

const generateCollectionId = (): string => {
  const db = getDb();
  const check = db.prepare("SELECT 1 FROM shared_collections WHERE id = ?");
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const id = randomBytes(8).toString("base64url");
    if (!check.get(id)) return id;
  }
  throw new HttpError(500, "could not allocate a collection id");
};

const hashesEqual = (left: string, right: string): boolean => {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
};

const hasValidManageToken = (row: SharedCollectionRow, token: string | null): boolean => {
  if (!token) return false;
  return hashesEqual(row.manage_token_hash, hashManageToken(token));
};

const assertCanManage = (row: SharedCollectionRow, auth: CollectionManageAuth): void => {
  const token = auth.manageToken?.trim() || null;
  const userId = auth.userId ?? null;

  if (hasValidManageToken(row, token)) return;
  if (userId && row.owner_user_id !== null && row.owner_user_id === userId) return;

  if (!token && !userId) throw new HttpError(401, "unauthorized");
  throw new HttpError(403, "forbidden");
};

let authModule: Promise<typeof import("./auth")> | undefined;
const getAuth = () => {
  authModule ??= import("./auth").catch((error: unknown) => {
    // Do not cache a transient import/DB failure forever.
    authModule = undefined;
    throw error;
  });
  return authModule;
};

/**
 * Publishing is available to local-only ponds too, so a missing session is
 * normal. When a session cookie is present the collection is attached to it.
 */
export const resolveOptionalSessionUserId = async (request: Request): Promise<string | null> => {
  try {
    const { auth } = await getAuth();
    const session = await auth.api.getSession({ headers: request.headers });
    return session?.user?.id ?? null;
  } catch {
    return null;
  }
};

export const createSharedCollection = (
  input: unknown,
  options: { ownerUserId?: string | null } = {},
): { collection: SharedCollection; manageToken: string } => {
  const data = validateCreateInput(input);
  const id = generateCollectionId();
  const manageToken = `${COLLECTION_TOKEN_PREFIX}${randomBytes(24).toString("base64url")}`;
  const now = Date.now();

  getDb()
    .prepare(
      `INSERT INTO shared_collections
         (id, owner_user_id, manage_token_hash, title, description, tags_json, items_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      options.ownerUserId ?? null,
      hashManageToken(manageToken),
      data.title,
      data.description,
      JSON.stringify(data.tags),
      JSON.stringify(data.items),
      now,
      now,
    );

  return {
    collection: {
      id,
      title: data.title,
      description: data.description,
      tags: data.tags,
      items: data.items,
      itemCount: data.items.length,
      createdAt: now,
      updatedAt: now,
    },
    manageToken,
  };
};

export const getSharedCollection = (id: string): SharedCollection | null => {
  const row = getRow(id);
  return row ? rowToCollection(row) : null;
};

export const updateSharedCollection = (
  id: string,
  input: unknown,
  auth: CollectionManageAuth = {},
): SharedCollection => {
  const row = getRow(id);
  if (!row) throw new HttpError(404, "not found");
  assertCanManage(row, auth);

  const patch = validatePatchInput(input);
  const title = patch.title ?? row.title;
  const description = patch.description ?? row.description;
  const tags = patch.tags ?? parseJsonArray<string>(row.tags_json);
  const items = patch.items ?? parseJsonArray<SharedCollectionItem>(row.items_json);
  if (items.length === 0) {
    throw new HttpError(400, "a collection needs at least one link");
  }

  const updatedAt = Math.max(Date.now(), row.updated_at + 1);
  getDb()
    .prepare(
      `UPDATE shared_collections
       SET title = ?, description = ?, tags_json = ?, items_json = ?, updated_at = ?
       WHERE id = ?`,
    )
    .run(title, description, JSON.stringify(tags), JSON.stringify(items), updatedAt, id);

  return {
    id: row.id,
    title,
    description,
    tags,
    items,
    itemCount: items.length,
    createdAt: row.created_at,
    updatedAt,
  };
};

export const deleteSharedCollection = (id: string, auth: CollectionManageAuth = {}): void => {
  const row = getRow(id);
  if (!row) throw new HttpError(404, "not found");
  assertCanManage(row, auth);
  getDb().prepare("DELETE FROM shared_collections WHERE id = ?").run(id);
};
