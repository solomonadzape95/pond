import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { HttpError } from "./http";

/**
 * The Better Auth session lookup is the only external boundary mocked here.
 * Validation, token hashing, authorization, SQLite migrations, and routes all
 * run for real.
 */
vi.mock("./auth", () => ({
  auth: {
    api: {
      getSession: async ({ headers }: { headers: Headers }) => {
        const userId = headers.get("x-test-user");
        return userId ? { user: { id: userId }, session: { id: "test-session" } } : null;
      },
    },
  },
}));

const file = path.join(os.tmpdir(), `pond-collections-${process.pid}-${Date.now()}.db`);
const BASE = "http://localhost:3000";

type DbModule = typeof import("./db");
type CollectionsModule = typeof import("./collections");
type CollectionsRoute = typeof import("../../app/api/collections/route");
type CollectionRoute = typeof import("../../app/api/collections/[id]/route");

let db: DbModule;
let collections: CollectionsModule;
let collectionsRoute: CollectionsRoute;
let collectionRoute: CollectionRoute;

beforeAll(async () => {
  process.env.DATABASE_PATH = file;
  process.env.BETTER_AUTH_URL = BASE;
  process.env.CORS_ORIGIN = BASE;

  db = await import("./db");
  collections = await import("./collections");
  collectionsRoute = await import("../../app/api/collections/route");
  collectionRoute = await import("../../app/api/collections/[id]/route");
});

afterAll(() => {
  try {
    db.getDb().close();
  } finally {
    const globalRef = globalThis as typeof globalThis & { __pinboardDb?: unknown };
    delete globalRef.__pinboardDb;
  }
  for (const suffix of ["", "-wal", "-shm"]) fs.rmSync(`${file}${suffix}`, { force: true });
});

type CollectionResponse = {
  id: string;
  title: string;
  description: string;
  tags: string[];
  items: Array<{
    url: string;
    title: string;
    domain: string;
    description?: string;
    tags: string[];
    note?: string;
    favicon?: string;
  }>;
  itemCount: number;
  createdAt: number;
  updatedAt: number;
};

type CreateResponse = {
  collection: CollectionResponse;
  sharePath: string;
  manageToken: string;
};

let ipCounter = 0;
const nextIp = () => `test-ip-${ipCounter++}`;

type RequestOptions = {
  user?: string;
  token?: string;
  ip?: string;
  origin?: string;
  body?: unknown;
  rawBody?: string;
};

const request = (method: string, pathname: string, options: RequestOptions = {}): Request => {
  const headers = new Headers();
  if (options.user) headers.set("x-test-user", options.user);
  if (options.token) headers.set("x-collection-token", options.token);
  if (options.origin) headers.set("origin", options.origin);
  headers.set("x-forwarded-for", options.ip ?? nextIp());
  if (options.body !== undefined || options.rawBody !== undefined) {
    headers.set("content-type", "application/json");
  }

  const body =
    options.rawBody !== undefined
      ? options.rawBody
      : options.body === undefined
        ? undefined
        : JSON.stringify(options.body);

  return new Request(new URL(pathname, BASE), { method, headers, body });
};

const params = (id: string) => ({ params: Promise.resolve({ id }) });

const createUser = (id: string): void => {
  db.getDb()
    .prepare(
      `INSERT INTO "user" (id, name, email, "emailVerified", "createdAt", "updatedAt")
       VALUES (?, ?, ?, 1, ?, ?)`,
    )
    .run(id, id, `${id}@example.com`, "2026-01-01T00:00:00.000Z", "2026-01-01T00:00:00.000Z");
};

const countRows = (sql: string, ...values: Array<string | number>): number =>
  db.getDb().prepare(sql).pluck().get(...values) as number;

const item = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  url: "https://example.com/article",
  title: "Example article",
  domain: "example.com",
  tags: ["Reading", "  #Longform "],
  ...overrides,
});

const payload = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  title: "  Reading list  ",
  description: "  Good reads  ",
  tags: ["Reading", "#reading", "Longform"],
  items: [item()],
  ...overrides,
});

const createViaRoute = async (overrides: Record<string, unknown> = {}, options: RequestOptions = {}) => {
  const response = await collectionsRoute.POST(
    request("POST", "/api/collections", { body: payload(overrides), ...options }),
  );
  const body = (await response.json()) as CreateResponse;
  return { response, body };
};

describe("shared collections API", () => {
  it("creates a collection, returns share path and manage token, and stores only the token hash", async () => {
    const { response, body } = await createViaRoute();
    expect(response.status).toBe(201);

    const { collection, sharePath, manageToken } = body;
    expect(collection.id).toMatch(/^[A-Za-z0-9_-]{10,12}$/);
    expect(collection).toMatchObject({
      title: "Reading list",
      description: "Good reads",
      tags: ["reading", "longform"],
      itemCount: 1,
    });
    expect(collection.items[0]).toMatchObject({
      url: "https://example.com/article",
      title: "Example article",
      domain: "example.com",
      tags: ["reading", "longform"],
    });
    expect(typeof collection.createdAt).toBe("number");
    expect(collection.updatedAt).toBe(collection.createdAt);
    expect(collection).not.toHaveProperty("manageToken");
    expect(sharePath).toBe(`/c/${collection.id}`);
    expect(manageToken).toMatch(/^pond_col_[A-Za-z0-9_-]{32,}$/);

    const row = db
      .getDb()
      .prepare("SELECT owner_user_id, manage_token_hash FROM shared_collections WHERE id = ?")
      .get(collection.id) as { owner_user_id: string | null; manage_token_hash: string };
    expect(row.owner_user_id).toBeNull();
    expect(row.manage_token_hash).not.toBe(manageToken);
    expect(row.manage_token_hash).toBe(
      createHash("sha256").update(`pond-collection:${manageToken}`).digest("base64url"),
    );
    expect(row.manage_token_hash).toBe(collections.hashManageToken(manageToken));

    const get = await collectionRoute.GET(
      request("GET", `/api/collections/${collection.id}`),
      params(collection.id),
    );
    expect(get.status).toBe(200);
    const got = (await get.json()) as { collection: CollectionResponse };
    expect(got.collection).toEqual(collection);

    const missing = await collectionRoute.GET(
      request("GET", "/api/collections/missing-id-12345"),
      params("missing-id-12345"),
    );
    expect(missing.status).toBe(404);
  });

  it("rejects unsafe URLs, empty items, oversized payloads, and malformed bodies", async () => {
    const before = countRows("SELECT COUNT(*) FROM shared_collections");

    const badPayloads: Array<Record<string, unknown>> = [
      payload({ items: [] }),
      payload({ items: [item({ url: "javascript:alert(1)" })] }),
      payload({ items: [item({ url: "data:text/html,<h1>hi</h1>" })] }),
      payload({ items: [item({ url: "ftp://example.com/file" })] }),
      payload({ items: [item({ url: "not a url" })] }),
      payload({ items: "nope" }),
      payload({ title: "" }),
      payload({ title: undefined }),
      payload({ title: "t".repeat(121) }),
      payload({ description: "d".repeat(401) }),
      payload({ tags: Array.from({ length: 25 }, (_, index) => `tag-${index}`) }),
      payload({ tags: ["x".repeat(49)] }),
      payload({ tags: "nope" }),
      payload({
        items: Array.from({ length: 501 }, (_, index) =>
          item({ url: `https://example.com/${index}` }),
        ),
      }),
      { ...payload(), extra: true },
    ];

    for (const bad of badPayloads) {
      const response = await collectionsRoute.POST(
        request("POST", "/api/collections", { body: bad }),
      );
      expect(response.status).toBe(400);
    }

    const invalidJson = await collectionsRoute.POST(
      request("POST", "/api/collections", { rawBody: "{" }),
    );
    expect(invalidJson.status).toBe(400);

    const hugeBody = JSON.stringify(
      payload({
        items: [item({ url: "https://example.com/big", title: "x".repeat(600 * 1024) })],
      }),
    );
    const tooBig = await collectionsRoute.POST(
      request("POST", "/api/collections", { rawBody: hugeBody }),
    );
    expect(tooBig.status).toBe(413);

    expect(() =>
      collections.createSharedCollection(
        payload({
          items: [item({ url: "https://example.com/big", title: "x".repeat(600 * 1024) })],
        }),
      ),
    ).toThrowError(HttpError);

    expect(countRows("SELECT COUNT(*) FROM shared_collections")).toBe(before);
  });

  it("sanitizes and clamps item fields and normalizes tags", async () => {
    const manyTags = Array.from({ length: 15 }, (_, index) => `Tag ${index}`);
    const { response, body } = await createViaRoute({
      title: "  Trimmed title  ",
      description: "  Trimmed description  ",
      tags: ["#Reading", " READING ", "Long Form"],
      items: [
        {
          url: "  https://example.com/path  ",
          title: "T".repeat(260),
          domain: "",
          description: "D".repeat(360),
          note: "N".repeat(700),
          tags: manyTags,
          favicon: "javascript:alert(1)",
          ignored: "field",
        },
        {
          url: "https://docs.example.org/guide",
          favicon: "https://docs.example.org/icon.png",
          tags: ["#Guide"],
        },
      ],
    });
    expect(response.status).toBe(201);
    expect(body.collection.title).toBe("Trimmed title");
    expect(body.collection.description).toBe("Trimmed description");
    expect(body.collection.tags).toEqual(["reading", "long form"]);
    expect(body.collection.itemCount).toBe(2);

    const [first, second] = body.collection.items;
    expect(first?.url).toBe("https://example.com/path");
    expect(first?.title).toHaveLength(200);
    expect(first?.description).toHaveLength(300);
    expect(first?.note).toHaveLength(600);
    expect(first?.domain).toBe("example.com");
    expect(first?.tags).toHaveLength(12);
    expect(first?.tags[0]).toBe("tag 0");
    expect(first).not.toHaveProperty("favicon");
    expect(first).not.toHaveProperty("ignored");

    expect(second?.title).toBe("docs.example.org");
    expect(second?.domain).toBe("docs.example.org");
    expect(second?.favicon).toBe("https://docs.example.org/icon.png");
    expect(second?.tags).toEqual(["guide"]);
    expect(second).not.toHaveProperty("description");
    expect(second).not.toHaveProperty("note");
  });

  it("authorizes updates and deletes with the manage token or the owner session", async () => {
    createUser("collection_owner");
    createUser("collection_other");

    const created = await createViaRoute({}, { user: "collection_owner" });
    expect(created.response.status).toBe(201);
    const { collection, manageToken } = created.body;

    const ownerRow = db
      .getDb()
      .prepare("SELECT owner_user_id FROM shared_collections WHERE id = ?")
      .get(collection.id) as { owner_user_id: string | null };
    expect(ownerRow.owner_user_id).toBe("collection_owner");

    // Anonymous requests have no credentials at all.
    const anonymousUpdate = await collectionRoute.PATCH(
      request("PATCH", `/api/collections/${collection.id}`, { body: { title: "Nope" } }),
      params(collection.id),
    );
    expect(anonymousUpdate.status).toBe(401);
    const anonymousDelete = await collectionRoute.DELETE(
      request("DELETE", `/api/collections/${collection.id}`),
      params(collection.id),
    );
    expect(anonymousDelete.status).toBe(401);

    // A signed-in user who is not the owner is forbidden.
    const otherUpdate = await collectionRoute.PATCH(
      request("PATCH", `/api/collections/${collection.id}`, {
        user: "collection_other",
        body: { title: "Nope" },
      }),
      params(collection.id),
    );
    expect(otherUpdate.status).toBe(403);
    const otherDelete = await collectionRoute.DELETE(
      request("DELETE", `/api/collections/${collection.id}`, { user: "collection_other" }),
      params(collection.id),
    );
    expect(otherDelete.status).toBe(403);

    // A wrong manage token is forbidden.
    const wrongTokenUpdate = await collectionRoute.PATCH(
      request("PATCH", `/api/collections/${collection.id}`, {
        token: "pond_col_wrong-token",
        body: { title: "Nope" },
      }),
      params(collection.id),
    );
    expect(wrongTokenUpdate.status).toBe(403);
    const wrongTokenDelete = await collectionRoute.DELETE(
      request("DELETE", `/api/collections/${collection.id}`, {
        token: "pond_col_wrong-token",
      }),
      params(collection.id),
    );
    expect(wrongTokenDelete.status).toBe(403);

    // The manage token updates title/description/tags and replaces the snapshot.
    const updated = await collectionRoute.PATCH(
      request("PATCH", `/api/collections/${collection.id}`, {
        token: manageToken,
        body: {
          title: "Updated title",
          description: "Updated description",
          tags: ["Updated"],
          items: [
            item({
              url: "https://example.org/next",
              title: "Next",
              domain: "example.org",
              tags: ["Next"],
            }),
          ],
        },
      }),
      params(collection.id),
    );
    expect(updated.status).toBe(200);
    const updatedBody = (await updated.json()) as { collection: CollectionResponse };
    expect(updatedBody.collection).toMatchObject({
      id: collection.id,
      title: "Updated title",
      description: "Updated description",
      tags: ["updated"],
      itemCount: 1,
    });
    expect(updatedBody.collection.items[0]).toMatchObject({
      url: "https://example.org/next",
      tags: ["next"],
    });
    expect(updatedBody.collection.updatedAt).toBeGreaterThan(collection.updatedAt);
    expect(updatedBody.collection.createdAt).toBe(collection.createdAt);

    // The owner session can patch; omitted fields are preserved.
    const ownerPatch = await collectionRoute.PATCH(
      request("PATCH", `/api/collections/${collection.id}`, {
        user: "collection_owner",
        body: { description: "Owner edited" },
      }),
      params(collection.id),
    );
    expect(ownerPatch.status).toBe(200);
    const ownerBody = (await ownerPatch.json()) as { collection: CollectionResponse };
    expect(ownerBody.collection).toMatchObject({
      title: "Updated title",
      description: "Owner edited",
      tags: ["updated"],
      itemCount: 1,
    });
    expect(ownerBody.collection.updatedAt).toBeGreaterThan(updatedBody.collection.updatedAt);

    // Invalid patches do not touch the row.
    const badPatch = await collectionRoute.PATCH(
      request("PATCH", `/api/collections/${collection.id}`, {
        user: "collection_owner",
        body: { items: [] },
      }),
      params(collection.id),
    );
    expect(badPatch.status).toBe(400);
    const badPatchUrl = await collectionRoute.PATCH(
      request("PATCH", `/api/collections/${collection.id}`, {
        user: "collection_owner",
        body: { items: [item({ url: "javascript:alert(2)" })] },
      }),
      params(collection.id),
    );
    expect(badPatchUrl.status).toBe(400);

    // A local-only (ownerless) collection can never be managed by a session.
    const local = await createViaRoute();
    expect(local.response.status).toBe(201);
    const sessionOnLocal = await collectionRoute.PATCH(
      request("PATCH", `/api/collections/${local.body.collection.id}`, {
        user: "collection_owner",
        body: { title: "Nope" },
      }),
      params(local.body.collection.id),
    );
    expect(sessionOnLocal.status).toBe(403);

    // Owner session delete unpublishes immediately.
    const deleted = await collectionRoute.DELETE(
      request("DELETE", `/api/collections/${collection.id}`, { user: "collection_owner" }),
      params(collection.id),
    );
    expect(deleted.status).toBe(204);
    expect(
      countRows("SELECT COUNT(*) FROM shared_collections WHERE id = ?", collection.id),
    ).toBe(0);
    const gone = await collectionRoute.GET(
      request("GET", `/api/collections/${collection.id}`),
      params(collection.id),
    );
    expect(gone.status).toBe(404);
  });

  it("rejects cross-origin mutations and rate-limits creation", async () => {
    const blocked = await collectionsRoute.POST(
      request("POST", "/api/collections", {
        body: payload(),
        origin: "https://evil.example",
      }),
    );
    expect(blocked.status).toBe(403);

    const allowed = await collectionsRoute.POST(
      request("POST", "/api/collections", { body: payload(), origin: BASE }),
    );
    expect(allowed.status).toBe(201);

    const ip = "203.0.113.77";
    for (let index = 0; index < 20; index += 1) {
      const response = await collectionsRoute.POST(
        request("POST", "/api/collections", { body: {}, ip }),
      );
      expect(response.status).toBe(400);
    }
    const limited = await collectionsRoute.POST(
      request("POST", "/api/collections", { body: payload(), ip }),
    );
    expect(limited.status).toBe(429);
    expect(limited.headers.get("retry-after")).toBeTruthy();
  });
});

describe("collections module", () => {
  it("creates, reads, updates, and deletes directly with timing-safe token checks", () => {
    const created = collections.createSharedCollection(payload());
    expect(created.manageToken).toMatch(/^pond_col_/);
    const { id } = created.collection;
    expect(collections.getSharedCollection(id)).toEqual(created.collection);

    expect(() =>
      collections.updateSharedCollection(
        id,
        { title: "Hacked" },
        { manageToken: `${created.manageToken}x` },
      ),
    ).toThrowError(HttpError);
    try {
      collections.updateSharedCollection(id, { title: "Hacked" }, { manageToken: "nope" });
      throw new Error("expected rejection");
    } catch (error) {
      expect(error).toBeInstanceOf(HttpError);
      expect((error as HttpError).status).toBe(403);
    }

    const updated = collections.updateSharedCollection(
      id,
      { title: "Direct update" },
      { manageToken: created.manageToken },
    );
    expect(updated.title).toBe("Direct update");
    expect(updated.updatedAt).toBeGreaterThan(created.collection.updatedAt);

    expect(() => collections.deleteSharedCollection(id, {})).toThrowError(HttpError);
    try {
      collections.deleteSharedCollection(id, { manageToken: "wrong" });
      throw new Error("expected rejection");
    } catch (error) {
      expect(error).toBeInstanceOf(HttpError);
      expect((error as HttpError).status).toBe(403);
    }
    expect(collections.getSharedCollection(id)).not.toBeNull();

    collections.deleteSharedCollection(id, { manageToken: created.manageToken });
    expect(collections.getSharedCollection(id)).toBeNull();
    try {
      collections.deleteSharedCollection(id, { manageToken: created.manageToken });
      throw new Error("expected rejection");
    } catch (error) {
      expect(error).toBeInstanceOf(HttpError);
      expect((error as HttpError).status).toBe(404);
    }
  });

  it("does not leak the manage token through the public collection shape", () => {
    const created = collections.createSharedCollection(payload());
    const publicShape = collections.getSharedCollection(created.collection.id);
    expect(publicShape).not.toBeNull();
    expect(JSON.stringify(publicShape)).not.toContain(created.manageToken);
    expect(publicShape).not.toHaveProperty("manageToken");
    expect(publicShape).not.toHaveProperty("manage_token_hash");
    expect(publicShape).not.toHaveProperty("ownerUserId");
  });
});
