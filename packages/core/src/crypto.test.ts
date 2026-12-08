import { describe, expect, it } from "vitest";
import { createBoardIdentity, decryptPin, encryptPin, restoreBoardIdentity } from "./crypto";
import type { Pin } from "./types";

describe("crypto", () => {
  it("round-trips a sync code", async () => {
    const identity = await createBoardIdentity();
    const restored = await restoreBoardIdentity(identity.syncCode);
    expect(restored.boardId).toBe(identity.boardId);
    expect(restored.syncSecret).toBe(identity.syncSecret);
    expect(restored.authToken).toBe(identity.authToken);
  });

  it("encrypts and decrypts a pin with matching identity", async () => {
    const identity = await createBoardIdentity();
    const pin: Pin = {
      id: "pin-1",
      url: "https://example.com",
      urlCanonical: "https://example.com/",
      domain: "example.com",
      title: "Example",
      description: "A test pin",
      summary: "A test pin",
      tags: ["testing"],
      status: "ready",
      createdAt: 1,
      updatedAt: 2,
    };
    const record = await encryptPin(pin, identity.encryptionKey);
    const decrypted = await decryptPin(record, identity.encryptionKey);
    expect(decrypted.title).toBe("Example");
    expect(decrypted.tags).toEqual(["testing"]);
  });

  it("encrypts a minimal tombstone", async () => {
    const identity = await createBoardIdentity();
    const tombstone: Pin = {
      id: "pin-2",
      url: "https://example.com",
      urlCanonical: "https://example.com/",
      domain: "example.com",
      title: "Example",
      description: "A test pin",
      summary: "A test pin",
      tags: ["testing"],
      status: "ready",
      createdAt: 1,
      updatedAt: 3,
      deleted: true,
    };
    const record = await encryptPin(tombstone, identity.encryptionKey);
    expect(record.ciphertext.length).toBeLessThan(500);
    const decrypted = await decryptPin(record, identity.encryptionKey);
    expect(decrypted.deleted).toBe(true);
    expect(decrypted.id).toBe("pin-2");
  });

  it("rejects tampered record metadata", async () => {
    const identity = await createBoardIdentity();
    const pin: Pin = {
      id: "pin-3",
      url: "https://example.com",
      urlCanonical: "https://example.com/",
      domain: "example.com",
      title: "Example",
      description: "",
      summary: "",
      tags: [],
      status: "ready",
      createdAt: 1,
      updatedAt: 2,
    };
    const record = await encryptPin(pin, identity.encryptionKey);
    await expect(decryptPin({ ...record, updatedAt: 3 }, identity.encryptionKey)).rejects.toThrow();
  });

  it("rejects a non-http url", async () => {
    const identity = await createBoardIdentity();
    const pin: Pin = {
      id: "pin-4",
      url: "javascript:alert(1)",
      urlCanonical: "",
      domain: "",
      title: "Bad",
      description: "",
      summary: "",
      tags: [],
      status: "ready",
      createdAt: 1,
      updatedAt: 2,
    };
    const record = await encryptPin(pin, identity.encryptionKey);
    await expect(decryptPin(record, identity.encryptionKey)).rejects.toThrow("Invalid pin URL");
  });
});
