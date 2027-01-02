import { describe, expect, it } from "vitest";
import { bytesToBase64Url } from "./crypto";
import { encodePairCode, parsePairCode } from "./pair-code";

const dekOf = (fill: number): string => bytesToBase64Url(new Uint8Array(32).fill(fill));
const originB64 = (origin: string): string => bytesToBase64Url(new TextEncoder().encode(origin));

describe("pair code", () => {
  const dek = dekOf(7);
  const webUrl = "https://pond.example";
  const connectCode = "AbCdEfGhIjKlMnOpQrStUvWxYz012345";

  it("round-trips the origin, connect code, and pond key", () => {
    const code = encodePairCode({ webUrl, connectCode, dek });
    expect(code).toBe(`pond-pair://${originB64(webUrl)}.${connectCode}.${dek}`);
    expect(parsePairCode(code)).toEqual({ webUrl, connectCode, dek });
  });

  it("accepts localhost and ports, and trims outer whitespace", () => {
    const local = encodePairCode({
      webUrl: "http://localhost:3000/",
      connectCode,
      dek,
    });
    expect(parsePairCode(`  ${local}\n`)).toEqual({
      webUrl: "http://localhost:3000",
      connectCode,
      dek,
    });
  });

  it("rejects invalid origins", () => {
    for (const bad of [
      "",
      "not a url",
      "ftp://pond.example",
      "javascript:alert(1)",
      "https://pond.example/path",
      "https://pond.example?x=1",
      "https://user:pass@pond.example",
    ]) {
      expect(() => encodePairCode({ webUrl: bad, connectCode, dek })).toThrow();
    }
  });

  it("rejects missing or malformed connect codes and keys", () => {
    expect(() => encodePairCode({ webUrl, connectCode: "", dek })).toThrow(/Connect code/);
    expect(() => encodePairCode({ webUrl, connectCode: "bad.code", dek })).toThrow(
      /Connect code/,
    );
    expect(() => encodePairCode({ webUrl, connectCode, dek: "" })).toThrow(/Pond key/);
    expect(() => encodePairCode({ webUrl, connectCode, dek: "short" })).toThrow(/Pond key/);
    expect(() =>
      encodePairCode({ webUrl, connectCode, dek: `${dek.slice(0, 42)}!` }),
    ).toThrow(/Pond key/);
  });

  it("rejects non-canonical keys with a non-zero trailing bit", () => {
    // 43 base64url chars decode 32 bytes; only the first 4 bits of the last
    // character carry data, so changing the low bits is non-canonical.
    const last = dek.slice(-1);
    const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    const index = alphabet.indexOf(last);
    const badLast = alphabet[index ^ 1]!;
    expect(() =>
      encodePairCode({ webUrl, connectCode, dek: `${dek.slice(0, 42)}${badLast}` }),
    ).toThrow(/Pond key/);
  });

  it("rejects malformed pair codes with descriptive errors", () => {
    expect(() => parsePairCode("")).toThrow(/required/);
    expect(() => parsePairCode("https://pond.example")).toThrow(/pond-pair:\/\//);
    expect(() => parsePairCode(`pond-pair://${originB64(webUrl)}.${connectCode}`)).toThrow(
      /malformed/,
    );
    expect(() => parsePairCode(`pond-pair://${originB64(webUrl)}.${connectCode}.${dek}.extra`)).toThrow(
      /malformed/,
    );
    expect(() => parsePairCode(`pond-pair://.${connectCode}.${dek}`)).toThrow(/origin/);
    expect(() => parsePairCode(`pond-pair://${originB64(webUrl)}..${dek}`)).toThrow(
      /connect code/,
    );
    expect(() => parsePairCode(`pond-pair://${originB64(webUrl)}.${connectCode}.`)).toThrow(
      /pond key/,
    );
  });

  it("rejects origins that decode to a non-origin or non-http URL", () => {
    const withPath = originB64("https://pond.example/path");
    expect(() => parsePairCode(`pond-pair://${withPath}.${connectCode}.${dek}`)).toThrow(
      /origin/,
    );
    const ftp = originB64("ftp://pond.example");
    expect(() => parsePairCode(`pond-pair://${ftp}.${connectCode}.${dek}`)).toThrow(/origin/);
    expect(() => parsePairCode(`pond-pair://***.${connectCode}.${dek}`)).toThrow(/origin/);
  });
});
