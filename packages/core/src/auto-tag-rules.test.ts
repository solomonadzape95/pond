import { describe, expect, it } from "vitest";
import { matchAutoTagRules, parseAutoTagRules } from "./auto-tag-rules";

describe("parseAutoTagRules", () => {
  it("parses rules, ignores blanks and comments, and records line numbers", () => {
    const script = [
      "# design inspiration",
      "",
      'awwwards.com "web design" inspiration',
      "  # indented comment",
      "youtube.com video  # trailing comment",
      "gist.github.com code snippets",
    ].join("\n");

    expect(parseAutoTagRules(script)).toEqual([
      { pattern: "awwwards.com", tags: ["web design", "inspiration"], line: 3 },
      { pattern: "youtube.com", tags: ["video"], line: 5 },
      { pattern: "gist.github.com", tags: ["code", "snippets"], line: 6 },
    ]);
  });

  it("supports single-quoted tags and hashes inside a token", () => {
    const rules = parseAutoTagRules("example.com 'long tag' tag\nfoo.com/a#section hash");
    expect(rules).toEqual([
      { pattern: "example.com", tags: ["long tag", "tag"], line: 1 },
      { pattern: "foo.com/a#section", tags: ["hash"], line: 2 },
    ]);
  });

  it("skips lines without tags and invalid URL patterns", () => {
    expect(parseAutoTagRules("example.com\nhttp://[ broken\n[,] broken")).toEqual([]);
  });

  it("handles CRLF line endings", () => {
    expect(parseAutoTagRules("a.com one\r\nb.com two")).toEqual([
      { pattern: "a.com", tags: ["one"], line: 1 },
      { pattern: "b.com", tags: ["two"], line: 2 },
    ]);
  });
});

describe("matchAutoTagRules hostname semantics", () => {
  const script = [
    "youtube.com video",
    "are.na inspiration",
    "gist.github.com code",
    "example.co.uk uk",
    "localhost dev",
  ].join("\n");

  it("matches an apex domain and all its subdomains", () => {
    expect(matchAutoTagRules(script, "https://youtube.com/watch?v=1")).toEqual(["video"]);
    expect(matchAutoTagRules(script, "https://www.youtube.com/watch?v=1")).toEqual(["video"]);
    expect(matchAutoTagRules(script, "https://m.youtube.com/watch?v=1")).toEqual(["video"]);
    expect(matchAutoTagRules(script, "https://www.are.na/block/1")).toEqual(["inspiration"]);
  });

  it("enforces domain boundaries and does not match partial suffixes", () => {
    expect(matchAutoTagRules(script, "https://notyoutube.com/watch")).toEqual([]);
    expect(matchAutoTagRules(script, "https://youtube.com.evil.com/watch")).toEqual([]);
    expect(matchAutoTagRules(script, "https://myare.na/")).toEqual([]);
  });

  it("matches subdomain rules exactly, not the apex or other subdomains", () => {
    expect(matchAutoTagRules(script, "https://gist.github.com/user/1")).toEqual(["code"]);
    expect(matchAutoTagRules(script, "https://github.com/user/1")).toEqual([]);
    expect(matchAutoTagRules(script, "https://gist.github.com.evil.com/")).toEqual([]);
    expect(matchAutoTagRules(script, "https://api.gist.github.com/")).toEqual([]);
  });

  it("matches multi-label TLDs and single-label hosts exactly", () => {
    expect(matchAutoTagRules(script, "https://example.co.uk/page")).toEqual(["uk"]);
    expect(matchAutoTagRules(script, "https://www.example.co.uk/page")).toEqual([]);
    expect(matchAutoTagRules(script, "http://localhost:3000/")).toEqual(["dev"]);
  });

  it("is case-insensitive on the hostname", () => {
    expect(matchAutoTagRules("YouTube.COM video", "https://WWW.YOUTUBE.COM/watch")).toEqual(["video"]);
  });

  it("supports patterns with an explicit scheme", () => {
    expect(matchAutoTagRules("https://youtube.com video", "https://www.youtube.com/watch")).toEqual([
      "video",
    ]);
  });
});

describe("matchAutoTagRules path, query and fragment semantics", () => {
  const script = [
    "github.com/issues issues",
    "example.com/docs docs",
    "example.com/blog/ blog",
    "example.com/filter?tag=design&sort=top filtered",
    "example.com/search?q searched",
    "example.com/page#install setup",
  ].join("\n");

  it("matches path prefixes on segment boundaries only", () => {
    expect(matchAutoTagRules(script, "https://github.com/issues")).toEqual(["issues"]);
    expect(matchAutoTagRules(script, "https://github.com/issues/123")).toEqual(["issues"]);
    expect(matchAutoTagRules(script, "https://github.com/issues-archive")).toEqual([]);
    expect(matchAutoTagRules(script, "https://example.com/docs")).toEqual(["docs"]);
    expect(matchAutoTagRules(script, "https://example.com/docs/api")).toEqual(["docs"]);
    expect(matchAutoTagRules(script, "https://example.com/docsets")).toEqual([]);
  });

  it("matches paths ending in a slash as raw prefixes", () => {
    expect(matchAutoTagRules(script, "https://example.com/blog/")).toEqual(["blog"]);
    expect(matchAutoTagRules(script, "https://example.com/blog/post")).toEqual(["blog"]);
    expect(matchAutoTagRules(script, "https://example.com/blog")).toEqual([]);
  });

  it("matches paths case-insensitively", () => {
    expect(matchAutoTagRules(script, "https://github.com/Issues/1")).toEqual(["issues"]);
    expect(matchAutoTagRules("example.com/DOCS docs", "https://example.com/docs")).toEqual(["docs"]);
  });

  it("requires every query parameter, key-only params just need the key", () => {
    expect(matchAutoTagRules(script, "https://example.com/filter?tag=design&sort=top")).toEqual([
      "filtered",
    ]);
    expect(matchAutoTagRules(script, "https://example.com/filter?sort=top&tag=design&page=2")).toEqual([
      "filtered",
    ]);
    expect(matchAutoTagRules(script, "https://example.com/filter?tag=design")).toEqual([]);
    expect(matchAutoTagRules(script, "https://example.com/filter?tag=code&sort=top")).toEqual([]);
    expect(matchAutoTagRules(script, "https://example.com/search?q=anything")).toEqual(["searched"]);
    expect(matchAutoTagRules(script, "https://example.com/search?q=")).toEqual(["searched"]);
    expect(matchAutoTagRules(script, "https://example.com/search")).toEqual([]);
  });

  it("matches query params case-insensitively", () => {
    expect(matchAutoTagRules(script, "https://example.com/filter?TAG=DESIGN&sort=top")).toEqual([
      "filtered",
    ]);
  });

  it("matches fragments by case-insensitive prefix", () => {
    expect(matchAutoTagRules(script, "https://example.com/page#install")).toEqual(["setup"]);
    expect(matchAutoTagRules(script, "https://example.com/page#Install-steps")).toEqual(["setup"]);
    expect(matchAutoTagRules(script, "https://example.com/page#other")).toEqual([]);
    expect(matchAutoTagRules(script, "https://example.com/page")).toEqual([]);
  });

  it("combines host, path, query and fragment in a single pattern", () => {
    const combined = "example.com/watch?v=abc#start video";
    expect(
      matchAutoTagRules(combined, "https://www.example.com/watch?v=abc&t=10#start-here"),
    ).toEqual(["video"]);
    expect(matchAutoTagRules(combined, "https://www.example.com/watch?v=abc")).toEqual([]);
    expect(matchAutoTagRules(combined, "https://www.example.com/other?v=abc#start")).toEqual([]);
  });

  it("does not match an unrelated protocol or invalid URL", () => {
    expect(matchAutoTagRules("example.com web", "ftp://example.com/file")).toEqual([]);
    expect(matchAutoTagRules("example.com web", "not a url")).toEqual([]);
    expect(matchAutoTagRules("example.com web", "mailto:hi@example.com")).toEqual([]);
  });
});

describe("matchAutoTagRules ordering and deduplication", () => {
  it("returns lowercased, deduplicated tags across matching rules in order", () => {
    const script = [
      "youtube.com Video Google",
      "www.youtube.com video watch",
      "youtube.com Shorts",
    ].join("\n");

    expect(matchAutoTagRules(script, "https://www.youtube.com/watch?v=1")).toEqual([
      "video",
      "google",
      "watch",
      "shorts",
    ]);
  });

  it("returns only the tags from rules that actually match", () => {
    const script = "youtube.com video\ngithub.com code";
    expect(matchAutoTagRules(script, "https://github.com/a/b")).toEqual(["code"]);
    expect(matchAutoTagRules(script, "https://example.com")).toEqual([]);
  });
});
