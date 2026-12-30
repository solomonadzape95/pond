import { describe, expect, it } from "vitest";
import {
  detectAndParseBookmarks,
  exportNetscapeHtml,
  parseNetscapeHtml,
  parsePondExportJson,
} from "./bookmarks-io";

const chromeHtml = `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">
<TITLE>Bookmarks</TITLE>
<H1>Bookmarks</H1>
<DL><p>
    <DT><H3 ADD_DATE="1700000000" PERSONAL_TOOLBAR_FOLDER="true">Bookmarks bar</H3>
    <DL><p>
        <DT><A HREF="https://example.com/" ADD_DATE="1700000000" ICON="data:image/png;base64,aaa">Example &amp; Co</A>
        <DT><A HREF="https://www.youtube.com/watch?v=abc" ADD_DATE="1700000001">YouTube</A>
        <DT><H3 ADD_DATE="1700000002">Design Inspiration</H3>
        <DL><p>
            <DT><A HREF="https://awwwards.com/" ADD_DATE="1700000003">Awwwards</A>
            <DT><A HREF="javascript:alert(1)" ADD_DATE="1700000004">Bookmarklet</A>
            <DT><A HREF="chrome://extensions" ADD_DATE="1700000004">Extensions</A>
        </DL><p>
    </DL><p>
    <DT><H3>Other bookmarks</H3>
    <DL><p>
        <DT><A HREF="https://example.org/path" ADD_DATE="1700000005">Other</A>
    </DL><p>
</DL><p>`;

describe("parseNetscapeHtml", () => {
  it("parses Chrome-style exports with nested folders as tags", () => {
    const bookmarks = parseNetscapeHtml(chromeHtml);

    expect(bookmarks).toHaveLength(4);
    expect(bookmarks[0]).toEqual({
      url: "https://example.com/",
      title: "Example & Co",
      tags: [],
      createdAt: 1700000000 * 1000,
    });
    expect(bookmarks[1]).toEqual({
      url: "https://www.youtube.com/watch?v=abc",
      title: "YouTube",
      tags: [],
      createdAt: 1700000001 * 1000,
    });
    expect(bookmarks[2]).toEqual({
      url: "https://awwwards.com/",
      title: "Awwwards",
      tags: ["design inspiration"],
      createdAt: 1700000003 * 1000,
    });
    expect(bookmarks[3]).toEqual({
      url: "https://example.org/path",
      title: "Other",
      tags: [],
      createdAt: 1700000005 * 1000,
    });
  });

  it("skips boilerplate folders when folderAsTag is enabled", () => {
    const html = `<DL><p>
      <DT><H3>Bookmarks Menu</H3><DL><p>
        <DT><H3>Recipes</H3><DL><p>
          <DT><A HREF="https://cooking.example/one">One</A>
        </DL><p>
      </DL><p>
      <DT><H3>Favorites Bar</H3><DL><p>
        <DT><A HREF="https://example.com/fav">Fav</A>
      </DL><p>
      <DT><H3>Unsorted Bookmarks</H3><DL><p>
        <DT><A HREF="https://example.com/unsorted">Unsorted</A>
      </DL><p>
    </DL><p>`;

    const bookmarks = parseNetscapeHtml(html);
    expect(bookmarks.map((b) => b.tags)).toEqual([["recipes"], [], []]);
  });

  it("can disable folder tags entirely", () => {
    const html = `<DL><p>
      <DT><H3>Recipes</H3><DL><p>
        <DT><A HREF="https://cooking.example/one">One</A>
      </DL><p>
    </DL><p>`;

    expect(parseNetscapeHtml(html, { folderAsTag: false })[0]!.tags).toEqual([]);
  });

  it("marks bookmarks in a Reading List folder as unread and does not tag them", () => {
    const html = `<DL><p>
      <DT><H3>Reading List</H3><DL><p>
        <DT><A HREF="https://example.com/read">Read later</A>
      </DL><p>
    </DL><p>`;

    expect(parseNetscapeHtml(html)).toEqual([
      { url: "https://example.com/read", title: "Read later", tags: [], unread: true },
    ]);
    expect(parseNetscapeHtml(html, { folderAsTag: false })[0]!.unread).toBe(true);
  });

  it("parses Firefox-style attributes, entities, TAGS and DD descriptions", () => {
    const html = `<DL><p>
      <DT><A HREF="https://example.com/?a=1&amp;b=2" ADD_DATE="1712345678000" LAST_MODIFIED="1712345678" TAGS="Design, Web Design, design">
        Caf&#233; &lt;b&gt;Guide&lt;/b&gt; &#123;2024&#125; &#x1F600;
      </A>
      <DD>First line &amp; more&#39;s info <b>bold</b> &#x1F600;
      <DT><A HREF="https://example.com/second" ADD_DATE="1712345678" TOREAD="0">Second 'quoted' site</A>
    </DL><p>`;

    const bookmarks = parseNetscapeHtml(html);
    expect(bookmarks).toHaveLength(2);
    expect(bookmarks[0]).toEqual({
      url: "https://example.com/?a=1&b=2",
      title: "Café <b>Guide</b> {2024} 😀",
      description: "First line & more's info bold 😀",
      tags: ["design", "web design"],
      createdAt: 1712345678000,
    });
    expect(bookmarks[1]).toEqual({
      url: "https://example.com/second",
      title: "Second 'quoted' site",
      tags: [],
      unread: undefined,
      createdAt: 1712345678 * 1000,
    });
  });

  it("handles Linkding and Pinboard exports with TOREAD and TAGS", () => {
    const html = `<DL><p>
      <DT><A HREF="https://pinboard.in/export" ADD_DATE="1600000000" TAGS="pinboard, export" TOREAD="1">Pinboard export</A>
      <DD>Imported from Pinboard
      <DT><A HREF="https://linkding.example/bookmark/1" ADD_DATE="1600000001" TAGS="linkding" TOREAD="0">Linkding</A>
    </DL><p>`;

    const bookmarks = parseNetscapeHtml(html);
    expect(bookmarks[0]).toEqual({
      url: "https://pinboard.in/export",
      title: "Pinboard export",
      description: "Imported from Pinboard",
      tags: ["pinboard", "export"],
      unread: true,
      createdAt: 1600000000000,
    });
    expect(bookmarks[1]).toEqual({
      url: "https://linkding.example/bookmark/1",
      title: "Linkding",
      tags: ["linkding"],
      createdAt: 1600000001000,
    });
  });

  it("supports single-quoted HTML attributes and case-insensitive tags", () => {
    const html = `<dl><dt><h3>My Folder</h3><dl>
      <dt><a href='https://example.com/single' add_date='1600000000' tags='one, two'>Title</a>
      </dl></dl>`;

    expect(parseNetscapeHtml(html)).toEqual([
      {
        url: "https://example.com/single",
        title: "Title",
        tags: ["one", "two", "my folder"],
        createdAt: 1600000000000,
      },
    ]);
  });

  it("skips non-http(s) URLs", () => {
    const html = `<DL><p>
      <DT><A HREF="javascript:void(0)">JS</A>
      <DT><A HREF="chrome://bookmarks">Chrome</A>
      <DT><A HREF="place:sort=8">Places</A>
      <DT><A HREF="file:///tmp/a.html">File</A>
      <DT><A HREF="HTTP://Example.COM/ok">Ok</A>
    </DL><p>`;

    expect(parseNetscapeHtml(html).map((b) => b.url)).toEqual(["HTTP://Example.COM/ok"]);
  });

  it("handles missing titles, missing dates, invalid dates and empty input", () => {
    const html = `<DL><p>
      <DT><A HREF="https://example.com/" ADD_DATE="not-a-date"></A>
    </DL><p>`;

    expect(parseNetscapeHtml(html)).toEqual([
      { url: "https://example.com/", title: "https://example.com/", tags: [] },
    ]);
    expect(parseNetscapeHtml("")).toEqual([]);
  });

  it("does not attach a DD description to the wrong bookmark", () => {
    const html = `<DL><p>
      <DT><DD>orphan description
      <DT><A HREF="https://example.com/a">A</A>
      <DT><A HREF="https://example.com/b">B</A>
      <DD>B description
    </DL><p>`;

    expect(parseNetscapeHtml(html)).toEqual([
      { url: "https://example.com/a", title: "A", tags: [] },
      { url: "https://example.com/b", title: "B", description: "B description", tags: [] },
    ]);
  });
});

describe("exportNetscapeHtml", () => {
  const pins = [
    {
      url: 'https://example.com/?a=1&b="2"',
      title: "A & B <script>",
      description: "Description & <b>markup</b>",
      note: "A private note",
      tags: ["design", "Web Design"],
      createdAt: 1700000000500,
      unread: true,
    },
    {
      url: "https://example.com/deleted",
      title: "Deleted",
      description: "",
      tags: [],
      createdAt: 1700000001000,
      deleted: true,
    },
    {
      url: "https://example.com/plain",
      title: "",
      description: "",
      tags: [],
      createdAt: 1700000002000,
    },
  ];

  it("emits a valid Netscape header, escapes values and skips deleted pins", () => {
    const html = exportNetscapeHtml(pins);
    expect(html.startsWith("<!DOCTYPE NETSCAPE-Bookmark-file-1>")).toBe(true);
    expect(html).toContain('HREF="https://example.com/?a=1&amp;b=&quot;2&quot;"');
    expect(html).toContain('ADD_DATE="1700000000"');
    expect(html).toContain('TAGS="design,web design"');
    expect(html).toContain('TOREAD="1"');
    expect(html).toContain("A &amp; B &lt;script&gt;");
    expect(html).toContain("<DD>Description &amp; &lt;b&gt;markup&lt;/b&gt;\n\nA private note");
    expect(html).toContain(">https://example.com/plain</A>");
    expect(html).toContain('ADD_DATE="1700000002"');
    expect(html).not.toContain("Deleted");
    expect(html.endsWith("</DL><p>\n")).toBe(true);
  });

  it("round-trips through parseNetscapeHtml", () => {
    const roundTripPins = [
      {
        url: "https://example.com/a?x=1&y=2",
        title: "A & B",
        description: "Nice description",
        note: "",
        tags: ["one", "two"],
        createdAt: 1700000000000,
        unread: false,
      },
      {
        url: "https://example.com/b",
        title: "Read later",
        description: "",
        note: "My note",
        tags: [],
        createdAt: 1700000001000,
        unread: true,
      },
    ];

    const parsed = parseNetscapeHtml(exportNetscapeHtml(roundTripPins));
    expect(parsed).toEqual([
      {
        url: "https://example.com/a?x=1&y=2",
        title: "A & B",
        description: "Nice description",
        tags: ["one", "two"],
        createdAt: 1700000000000,
      },
      {
        url: "https://example.com/b",
        title: "Read later",
        description: "My note",
        tags: [],
        unread: true,
        createdAt: 1700000001000,
      },
    ]);
  });
});

describe("parsePondExportJson", () => {
  it("parses a versioned Pond export and preserves all fields", () => {
    const raw = JSON.stringify({
      version: 1,
      pins: [
        {
          id: "ignored",
          url: "https://example.com/a",
          title: "A",
          description: "Desc",
          note: "Note",
          selection: "Selected text",
          tags: ["Design", "design", " web design "],
          unread: true,
          archived: true,
          image: "https://example.com/img.png",
          favicon: "https://example.com/favicon.ico",
          createdAt: 1700000000000,
        },
        { url: "javascript:alert(1)", title: "Bad" },
        { url: "https://example.com/b", title: "B", tags: "one, two" },
        "not an object",
      ],
    });

    expect(parsePondExportJson(raw)).toEqual([
      {
        url: "https://example.com/a",
        title: "A",
        description: "Desc",
        note: "Note",
        selection: "Selected text",
        tags: ["design", "web design"],
        unread: true,
        archived: true,
        image: "https://example.com/img.png",
        favicon: "https://example.com/favicon.ico",
        createdAt: 1700000000000,
      },
      { url: "https://example.com/b", title: "B", tags: ["one", "two"] },
    ]);
  });

  it("accepts a bare JSON array of pins", () => {
    const raw = JSON.stringify([
      { url: "http://example.com", title: "HTTP", tags: [] },
      { url: "chrome://settings", title: "Skip" },
    ]);

    expect(parsePondExportJson(raw)).toEqual([
      { url: "http://example.com", title: "HTTP", tags: [] },
    ]);
  });

  it("throws clear errors for invalid JSON, unrecognized structures and unsupported versions", () => {
    expect(() => parsePondExportJson("{")).toThrow(/Invalid Pond export JSON/);
    expect(() => parsePondExportJson('"hello"')).toThrow(/Unrecognized Pond export structure/);
    expect(() => parsePondExportJson("{}")).toThrow(/Unrecognized Pond export structure/);
    expect(() => parsePondExportJson('{"version":2,"pins":[]}')).toThrow(
      /Unsupported Pond export version: 2/,
    );
    expect(() => parsePondExportJson("null")).toThrow(/Unrecognized Pond export structure/);
  });
});

describe("detectAndParseBookmarks", () => {
  it("detects Pond JSON by content or filename", () => {
    const raw = JSON.stringify({ version: 1, pins: [{ url: "https://example.com", title: "A", tags: [] }] });

    expect(detectAndParseBookmarks(raw)).toEqual({
      format: "pond-json",
      bookmarks: [{ url: "https://example.com", title: "A", tags: [] }],
    });
    expect(detectAndParseBookmarks(`  ${raw}`, "export.txt").format).toBe("pond-json");
    expect(detectAndParseBookmarks("[]", "anything.html").format).toBe("netscape-html");
  });

  it("detects Netscape HTML by content or filename", () => {
    const html = '<!DOCTYPE NETSCAPE-Bookmark-file-1><DL><DT><A HREF="https://example.com">A</A></DL>';
    const result = detectAndParseBookmarks(html);
    expect(result.format).toBe("netscape-html");
    expect(result.bookmarks).toEqual([{ url: "https://example.com", title: "A", tags: [] }]);

    const json = JSON.stringify([{ url: "https://example.com/j", title: "J", tags: [] }]);
    const byName = detectAndParseBookmarks(json, "pond-export.json");
    expect(byName.format).toBe("pond-json");
    expect(byName.bookmarks[0]!.url).toBe("https://example.com/j");
  });

  it("propagates parse errors for invalid .json files", () => {
    expect(() => detectAndParseBookmarks("{not json", "broken.json")).toThrow(/Invalid Pond export JSON/);
  });
});
