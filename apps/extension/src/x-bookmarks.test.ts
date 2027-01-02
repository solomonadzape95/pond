import { afterEach, describe, expect, it, vi } from "vitest";
import { isXBookmarksUrl, scrapeBookmarks, toCapture } from "@/src/x-bookmarks";
import {
  IMPORT_PROGRESS_KEY,
  IMPORT_RUNNING_KEY,
  isXBookmarksUrl as isFromUrlHelper,
  X_IMPORT_DEFAULT,
  X_IMPORT_MAX,
} from "@/src/x-bookmarks-url";
import {
  IMPORT_PROGRESS_KEY as MESSAGE_PROGRESS_KEY,
  IMPORT_RUNNING_KEY as MESSAGE_RUNNING_KEY,
} from "@/src/messages";

describe("isXBookmarksUrl", () => {
  it("accepts X/Twitter bookmark timeline urls and single subpaths", () => {
    const valid = [
      "https://x.com/i/bookmarks",
      "https://x.com/i/history",
      "https://x.com/i/history/",
      "https://x.com/i/bookmarks/12345",
      "https://x.com/i/history/abc_DEF-1",
      "https://www.x.com/i/history",
      "https://mobile.x.com/i/bookmarks",
      "https://twitter.com/i/bookmarks",
      "https://www.twitter.com/i/history",
      "https://mobile.twitter.com/i/bookmarks",
      "https://x.com/i/bookmarks?ref=home",
    ];
    for (const url of valid) expect(isXBookmarksUrl(url), url).toBe(true);
  });

  it("rejects non-bookmark, insecure, malformed, and lookalike urls", () => {
    const invalid = [
      undefined,
      "",
      "not a url",
      "http://x.com/i/bookmarks",
      "https://x.com/home",
      "https://x.com/i/bookmarks/123/extra",
      "https://x.com/i/other",
      "https://example.com/i/bookmarks",
      "https://x.com.evil.example/i/bookmarks",
      "https://notx.com/i/bookmarks",
      "https://x.com/i/",
      "javascript:alert(1)",
    ];
    for (const url of invalid) expect(isXBookmarksUrl(url), String(url)).toBe(false);
  });
});

describe("x-bookmarks module re-exports", () => {
  it("re-exports the shared constants and helper and matches message keys", () => {
    expect(isXBookmarksUrl).toBe(isFromUrlHelper);
    expect(X_IMPORT_MAX).toBe(1000);
    expect(X_IMPORT_DEFAULT).toBe(100);
    expect(IMPORT_RUNNING_KEY).toBe(MESSAGE_RUNNING_KEY);
    expect(IMPORT_PROGRESS_KEY).toBe(MESSAGE_PROGRESS_KEY);
  });
});

describe("toCapture", () => {
  it("rebuilds a safe capture from a scraped post", () => {
    const capture = toCapture({
      handle: "Alice_1",
      id: "1234567890",
      name: "  Alice \n  Example  ",
      text: "Hello   world\nagain",
      image: "https://pbs.twimg.com/media/abc.jpg?format=jpg&name=small",
    });
    expect(capture).toEqual({
      url: "https://x.com/Alice_1/status/1234567890",
      title: "Alice Example (@Alice_1): Hello world again",
      description: "Hello world again",
      image: "https://pbs.twimg.com/media/abc.jpg?format=jpg&name=small",
    });
  });

  it("falls back to @handle, clips long text, and handles empty fields", () => {
    const longText = `  ${"word ".repeat(500)}  `;
    const capture = toCapture({
      handle: "bob",
      id: "42",
      name: "   ",
      text: longText,
      image: "",
    });
    expect(capture?.title.startsWith("@bob (@bob): word")).toBe(true);
    expect(capture?.title).toContain("…");
    expect(capture?.description?.length).toBe(2000);
    expect(capture?.image).toBe("");
  });

  it("rejects malformed handles, ids, and non-objects", () => {
    const base = { handle: "alice", id: "123", name: "Alice", text: "hi", image: "" };
    expect(toCapture(null)).toBeNull();
    expect(toCapture("nope")).toBeNull();
    expect(toCapture(undefined)).toBeNull();
    expect(toCapture({ ...base, handle: "" })).toBeNull();
    expect(toCapture({ ...base, handle: "a".repeat(16) })).toBeNull();
    expect(toCapture({ ...base, handle: "bad-handle" })).toBeNull();
    expect(toCapture({ ...base, handle: "bad handle" })).toBeNull();
    expect(toCapture({ ...base, handle: "<script>" })).toBeNull();
    expect(toCapture({ ...base, id: "" })).toBeNull();
    expect(toCapture({ ...base, id: "12a" })).toBeNull();
    expect(toCapture({ ...base, id: "1".repeat(26) })).toBeNull();
  });

  it("keeps url construction immune to xss payloads in other fields", () => {
    const capture = toCapture({
      handle: "safe_user",
      id: "987654321",
      name: '<img src=x onerror="alert(1)">',
      text: '<script>alert("xss")</script>  spaced',
      image: "javascript:alert(1)",
    });
    expect(capture?.url).toBe("https://x.com/safe_user/status/987654321");
    expect(capture?.image).toBe("");
    expect(capture?.description).toBe('<script>alert("xss")</script> spaced');
  });

  it("only accepts https pbs.twimg.com images", () => {
    const base = { handle: "alice", id: "123", name: "Alice", text: "hi" };
    expect(toCapture({ ...base, image: "http://pbs.twimg.com/media/a.jpg" })?.image).toBe("");
    expect(toCapture({ ...base, image: "https://evil.example/a.jpg" })?.image).toBe("");
    expect(toCapture({ ...base, image: "https://pbs.twimg.com.evil.example/a.jpg" })?.image).toBe("");
    expect(toCapture({ ...base, image: "javascript:alert(1)" })?.image).toBe("");
    expect(toCapture({ ...base, image: "https://pbs.twimg.com/media/a.jpg" })?.image).toBe(
      "https://pbs.twimg.com/media/a.jpg",
    );
  });
});

type FakeTweet = {
  href: string;
  name: string;
  text?: string;
  articleTitle?: string;
  photo?: string;
  cardImage?: string;
  videoPoster?: string;
};

const makeFakeArticle = (tweet: FakeTweet) => ({
  nodeType: 1,
  matches: (selector: string) =>
    selector === "article" || selector === 'article[data-testid="tweet"]',
  querySelector: (selector: string) => {
    if (selector === "time") {
      return {
        closest: (ancestor: string) =>
          ancestor === 'a[href*="/status/"]'
            ? { getAttribute: (attr: string) => (attr === "href" ? tweet.href : null) }
            : null,
      };
    }
    if (selector === '[data-testid="User-Name"]') {
      return {
        querySelector: (sub: string) =>
          sub === "span" ? { innerText: tweet.name, textContent: tweet.name } : null,
      };
    }
    if (selector === '[data-testid="tweetText"]') {
      return tweet.text ? { innerText: tweet.text, textContent: tweet.text } : null;
    }
    if (selector === '[data-testid="twitterArticleTitle"]') {
      return tweet.articleTitle
        ? { innerText: tweet.articleTitle, textContent: tweet.articleTitle }
        : null;
    }
    if (selector === '[data-testid="tweetPhoto"] img') {
      return tweet.photo
        ? { getAttribute: (attr: string) => (attr === "src" ? tweet.photo : null) }
        : null;
    }
    if (selector === '[data-testid="card.layoutLarge.media"] img') {
      return tweet.cardImage
        ? { getAttribute: (attr: string) => (attr === "src" ? tweet.cardImage : null) }
        : null;
    }
    if (selector === "video") {
      return tweet.videoPoster
        ? { getAttribute: (attr: string) => (attr === "poster" ? tweet.videoPoster : null) }
        : null;
    }
    return null;
  },
});

describe("scrapeBookmarks", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("scrolls past 6 rounds when new tweets keep arriving, batches progress, and restores scrollY", async () => {
    vi.useFakeTimers();

    // 10 batches of 3 tweets = 30 tweets total (requires 9 scroll rounds > 6 idleRounds cap).
    const batches: FakeTweet[][] = Array.from({ length: 10 }, (_, batchIndex) =>
      Array.from({ length: 3 }, (_, offset) => {
        const num = batchIndex * 3 + offset + 1;
        return {
          href: `/user${num}/status/${1000 + num}`,
          name: `User ${num}`,
          text: num === 2 ? undefined : `Post ${num}`,
          articleTitle: num === 2 ? "Longform Article" : undefined,
          photo: num === 1 ? "https://pbs.twimg.com/media/one.jpg" : undefined,
          videoPoster: num === 3 ? "https://pbs.twimg.com/ext_tw_video_thumb/three.jpg" : undefined,
        };
      }),
    );

    let batchCursor = 0;
    let visible = batches[0]!.map(makeFakeArticle);
    let observerCallback: ((mutations: Array<{ addedNodes: unknown[] }>) => void) | null = null;
    const scrollTo = vi.fn();
    let scrollY = 120;

    class FakeMutationObserver {
      constructor(cb: (mutations: Array<{ addedNodes: unknown[] }>) => void) {
        observerCallback = cb;
      }
      observe() {}
      disconnect() {
        observerCallback = null;
      }
    }

    const sendMessage = vi.fn(() => Promise.resolve({ ok: true }));
    vi.stubGlobal("MutationObserver", FakeMutationObserver);
    vi.stubGlobal("browser", { runtime: { sendMessage } });
    vi.stubGlobal("document", {
      body: {},
      documentElement: {},
      querySelectorAll: (selector: string) =>
        selector.includes("article") ? visible : [],
    });
    vi.stubGlobal("window", {
      innerHeight: 800,
      get scrollY() {
        return scrollY;
      },
      scrollBy: (_x: number, y: number) => {
        scrollY += y;
        batchCursor += 1;
        const nextBatch = batches[batchCursor];
        if (nextBatch) {
          // Simulate X's virtualized timeline recycling earlier articles.
          visible = nextBatch.map(makeFakeArticle);
          setTimeout(() => {
            observerCallback?.([{ addedNodes: visible }]);
          }, 20);
        }
      },
      scrollTo,
    });

    const promise = scrapeBookmarks(25);
    await vi.runAllTimersAsync();
    const scraped = await promise;

    expect(scraped).toHaveLength(25);
    expect(scraped[0]).toEqual({
      handle: "user1",
      id: "1001",
      name: "User 1",
      text: "Post 1",
      image: "https://pbs.twimg.com/media/one.jpg",
    });
    expect(scraped[1]?.text).toBe("Longform Article");
    expect(scraped[2]?.image).toBe("https://pbs.twimg.com/ext_tw_video_thumb/three.jpg");
    expect(scraped[24]?.id).toBe("1025");
    expect(scrollTo).toHaveBeenCalledWith(0, 120);
    // Progress is batched per collect() pass (9 passes for 25 tweets), not 25 per-tweet messages.
    expect(sendMessage).toHaveBeenCalledTimes(9);
    expect(sendMessage).toHaveBeenLastCalledWith({
      type: "pinboard:import-progress",
      found: 25,
      limit: 25,
    });
  });

  it("scrapes the new /i/history DOM without data-testids, times, or legacy selectors", async () => {
    type HistoryAnchor = { href: string; text?: string };
    type HistoryPost = {
      innerText: string;
      anchors: HistoryAnchor[];
      images?: string[];
      videoPoster?: string;
    };

    const makeHistoryAnchor = (anchor: HistoryAnchor) => ({
      getAttribute: (attr: string) => (attr === "href" ? anchor.href : null),
      innerText: anchor.text ?? "",
      textContent: anchor.text ?? "",
    });

    const makeHistoryImage = (src: string) => ({
      getAttribute: (attr: string) => (attr === "src" ? src : null),
    });

    const makeHistoryArticle = (post: HistoryPost) => ({
      nodeType: 1,
      matches: (selector: string) => selector === "article",
      get innerText() {
        return post.innerText;
      },
      get textContent() {
        return post.innerText;
      },
      querySelector: (selector: string) => {
        if (selector === "video[poster]" || selector === "video") {
          if (!post.videoPoster) return null;
          return {
            getAttribute: (attr: string) => (attr === "poster" ? post.videoPoster : null),
          };
        }
        return null;
      },
      querySelectorAll: (selector: string) => {
        if (selector === 'a[href*="/status/"]') {
          return post.anchors
            .filter((anchor) => anchor.href.includes("/status/"))
            .map(makeHistoryAnchor);
        }
        if (selector === "a[href]") return post.anchors.map(makeHistoryAnchor);
        if (selector === "img[src]") return (post.images ?? []).map(makeHistoryImage);
        return [];
      },
    });

    const articles = [
      makeHistoryArticle({
        innerText: [
          "Amit Vadi",
          "@amitvadi",
          "Dec 31, 2026",
          "it’s time to build the future with the Gemini API... Show more",
          "79",
          "73",
          "702",
          "1.8K",
        ].join("\n"),
        anchors: [
          { href: "/amitvadi" },
          { href: "/amitvadi", text: "Amit Vadi" },
          { href: "/amitvadi", text: "@amitvadi" },
          { href: "/amitvadi/status/2138682848546545794/photo/1" },
          { href: "/amitvadi/status/2138682848546545794", text: "Dec 31, 2026" },
        ],
        images: [
          "https://pbs.twimg.com/profile_images/123/avatar.jpg",
          "https://pbs.twimg.com/media/abc123.jpg?format=jpg&name=small",
        ],
      }),
      makeHistoryArticle({
        innerText: [
          "Reposted",
          "Pinned",
          "Jane Doe",
          "@jane_doe",
          "2h",
          "Video post",
          "00:26",
          "12",
          "34",
          "56",
        ].join("\n"),
        anchors: [
          { href: "/jane_doe" },
          { href: "/jane_doe", text: "Jane Doe" },
          { href: "/jane_doe", text: "@jane_doe" },
          { href: "/jane_doe/status/555", text: "2h" },
        ],
        images: ["https://pbs.twimg.com/profile_images/456/jane.jpg"],
        videoPoster: "https://pbs.twimg.com/amplify_video_thumb/999/img/frame.jpg",
      }),
      makeHistoryArticle({
        innerText: [
          "·",
          "Sam Lee",
          "@sam_lee",
          "Jan 1",
          "Another post",
          "Show more",
          "Translate post",
          "7",
          "8",
        ].join("\n"),
        anchors: [
          { href: "/sam_lee", text: "Sam Lee" },
          { href: "/sam_lee", text: "@sam_lee" },
          { href: "/sam_lee/status/777/photo/1", text: "Jan 1" },
        ],
        images: [
          "https://pbs.twimg.com/profile_banners/789/banner.jpg",
          "https://pbs.twimg.com/amplify_video_thumb/555/img/thumb.jpg",
        ],
      }),
    ];

    vi.stubGlobal("document", {
      body: {},
      documentElement: {},
      querySelectorAll: (selector: string) =>
        selector.includes("article") ? articles : [],
    });
    vi.stubGlobal("window", {
      innerHeight: 800,
      scrollY: 40,
      scrollBy: vi.fn(),
      scrollTo: vi.fn(),
    });

    const scraped = await scrapeBookmarks(3);

    expect(scraped).toEqual([
      {
        handle: "amitvadi",
        id: "2138682848546545794",
        name: "Amit Vadi",
        text: "it’s time to build the future with the Gemini API...",
        image: "https://pbs.twimg.com/media/abc123.jpg?format=jpg&name=small",
      },
      {
        handle: "jane_doe",
        id: "555",
        name: "Jane Doe",
        text: "Video post",
        image: "https://pbs.twimg.com/amplify_video_thumb/999/img/frame.jpg",
      },
      {
        handle: "sam_lee",
        id: "777",
        name: "Sam Lee",
        text: "Another post",
        image: "https://pbs.twimg.com/amplify_video_thumb/555/img/thumb.jpg",
      },
    ]);
  });

  it("picks the exact status link over /photo links and strips relative timestamps", async () => {
    const markerAnchor = (href: string, text: string) => ({
      getAttribute: (attr: string) => (attr === "href" ? href : null),
      innerText: text,
      textContent: text,
    });
    const articles = [
      {
        nodeType: 1,
        matches: (selector: string) => selector === "article",
        innerText: [
          "Reposted",
          "Case User",
          "@Case_User",
          "14s",
          "Short update",
          "1.8K",
          "like",
        ].join("\n"),
        querySelector: () => null,
        querySelectorAll: (selector: string) => {
          if (selector === 'a[href*="/status/"]') {
            return [
              markerAnchor("/Case_User/status/900/photo/1", ""),
              markerAnchor("/Case_User/status/900", "14s"),
            ];
          }
          if (selector === "a[href]") {
            return [
              markerAnchor("/Case_User", "Case User"),
              markerAnchor("/Case_User", "@Case_User"),
            ];
          }
          if (selector === "img[src]") return [];
          return [];
        },
      },
    ];

    vi.stubGlobal("document", {
      body: {},
      documentElement: {},
      querySelectorAll: (selector: string) =>
        selector.includes("article") ? articles : [],
    });
    vi.stubGlobal("window", {
      innerHeight: 800,
      scrollY: 0,
      scrollBy: vi.fn(),
      scrollTo: vi.fn(),
    });

    const scraped = await scrapeBookmarks(1);
    expect(scraped).toEqual([
      {
        handle: "Case_User",
        id: "900",
        name: "Case User",
        text: "Short update",
        image: "",
      },
    ]);
  });

  it("stops after 6 empty scroll rounds when the timeline is exhausted", async () => {
    vi.useFakeTimers();
    const visible = [
      makeFakeArticle({ href: "/alice/status/1", name: "Alice", text: "Only one" }),
    ];
    const scrollBy = vi.fn();

    class IdleMutationObserver {
      observe() {}
      disconnect() {}
    }

    vi.stubGlobal("MutationObserver", IdleMutationObserver);
    vi.stubGlobal("document", {
      body: {},
      documentElement: {},
      querySelectorAll: () => visible,
    });
    vi.stubGlobal("window", {
      innerHeight: 800,
      scrollY: 0,
      scrollBy,
      scrollTo: vi.fn(),
    });

    const promise = scrapeBookmarks(100);
    await vi.runAllTimersAsync();
    const scraped = await promise;

    expect(scraped).toHaveLength(1);
    expect(scrollBy).toHaveBeenCalledTimes(6);
  });
});
