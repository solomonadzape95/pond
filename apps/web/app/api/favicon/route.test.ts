import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";

const fetchMock = vi.fn<typeof fetch>();

const requestFor = (query: string) => new Request(`http://localhost/api/favicon${query}`);

const imageResponse = (
  bytes: Uint8Array<ArrayBuffer> = new Uint8Array([137, 80, 78, 71]),
  contentType = "image/png",
) => new Response(bytes, { status: 200, headers: { "content-type": contentType } });

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("GET /api/favicon", () => {
  it.each([
    ["missing domain", "/api/favicon"],
    ["empty domain", "/api/favicon?domain="],
    ["single label", "/api/favicon?domain=example"],
    ["localhost", "/api/favicon?domain=localhost"],
    ["localhost subdomain", "/api/favicon?domain=app.localhost"],
    ["dot-local", "/api/favicon?domain=printer.local"],
    ["dot-internal", "/api/favicon?domain=db.internal"],
    ["dot-lan", "/api/favicon?domain=nas.lan"],
    ["home.arpa", "/api/favicon?domain=router.home.arpa"],
    ["ipv4 literal", "/api/favicon?domain=127.0.0.1"],
    ["ipv6 literal", "/api/favicon?domain=%5B%3A%3A1%5D"],
    ["uppercase host", "/api/favicon?domain=Example.com"],
    ["full url", "/api/favicon?domain=https%3A%2F%2Fexample.com%2Fpath"],
    ["path suffix", "/api/favicon?domain=example.com%2Fpath"],
    ["query suffix", "/api/favicon?domain=example.com%3Fa%3D1"],
    ["whitespace", "/api/favicon?domain=exa%20mple.com"],
    ["leading hyphen label", "/api/favicon?domain=-example.com"],
  ])("rejects %s with 400", async (_label, path) => {
    const response = await GET(requestFor(path));

    expect(response.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("proxies a Google favicon with cache headers", async () => {
    const bytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    fetchMock.mockResolvedValueOnce(imageResponse(bytes));

    const response = await GET(requestFor("?domain=example.com"));

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(response.headers.get("cache-control")).toBe(
      "public, max-age=604800, stale-while-revalidate=86400",
    );
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      "https://www.google.com/s2/favicons?domain=example.com&sz=64",
      expect.objectContaining({ redirect: "follow", signal: expect.any(AbortSignal) }),
    );
  });

  it("accepts subdomains and punycode hosts", async () => {
    fetchMock.mockResolvedValueOnce(imageResponse());

    const response = await GET(requestFor("?domain=xn--bcher-kva.example"));

    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledWith(
      "https://www.google.com/s2/favicons?domain=xn--bcher-kva.example&sz=64",
      expect.objectContaining({ redirect: "follow" }),
    );
  });

  it("falls back to DuckDuckGo when Google fails", async () => {
    const icon = new Uint8Array([0, 0, 1, 0]);
    fetchMock
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(imageResponse(icon, "application/octet-stream"));

    const response = await GET(requestFor("?domain=example.com"));

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/x-icon");
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(icon);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "https://icons.duckduckgo.com/ip3/example.com.ico",
      expect.objectContaining({ redirect: "follow" }),
    );
  });

  it("falls back when Google returns a non-image payload", async () => {
    fetchMock
      .mockResolvedValueOnce(
        new Response("<html>blocked</html>", {
          status: 200,
          headers: { "content-type": "text/html; charset=utf-8" },
        }),
      )
      .mockResolvedValueOnce(imageResponse(new Uint8Array([1, 2, 3]), "image/x-icon"));

    const response = await GET(requestFor("?domain=example.com"));

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/x-icon");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("returns 404 when both providers fail", async () => {
    fetchMock
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(new Response(null, { status: 502 }));

    const response = await GET(requestFor("?domain=example.com"));

    expect(response.status).toBe(404);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("returns 404 when both providers reject or throw", async () => {
    fetchMock
      .mockRejectedValueOnce(new Error("timeout"))
      .mockRejectedValueOnce(new Error("timeout"));

    const response = await GET(requestFor("?domain=example.com"));

    expect(response.status).toBe(404);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("rejects empty and oversized icon payloads", async () => {
    fetchMock
      .mockResolvedValueOnce(imageResponse(new Uint8Array()))
      .mockResolvedValueOnce(imageResponse(new Uint8Array(256 * 1024 + 1)));

    const response = await GET(requestFor("?domain=example.com"));

    expect(response.status).toBe(404);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("only allows octet-stream bodies from the .ico fallback", async () => {
    fetchMock
      .mockResolvedValueOnce(imageResponse(new Uint8Array([1]), "application/octet-stream"))
      .mockResolvedValueOnce(imageResponse(new Uint8Array([2]), "application/octet-stream"));

    const response = await GET(requestFor("?domain=example.com"));

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/x-icon");
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array([2]));
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
