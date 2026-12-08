import { afterEach, describe, expect, it, vi } from "vitest";
import { forgetDek, sealDek, unsealDek } from "./keyring";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("keyring without IndexedDB", () => {
  it("fails gracefully instead of throwing", async () => {
    vi.stubGlobal("indexedDB", undefined);

    await expect(sealDek("pond-1", new Uint8Array(32))).resolves.toBe(false);
    await expect(unsealDek("pond-1")).resolves.toBeNull();
    await expect(forgetDek("pond-1")).resolves.toBeUndefined();
  });

  it("rejects a DEK with the wrong length before touching storage", async () => {
    const open = vi.fn();
    vi.stubGlobal("indexedDB", { open });
    await expect(sealDek("pond-1", new Uint8Array(16))).resolves.toBe(false);
    expect(open).not.toHaveBeenCalled();
  });
});
