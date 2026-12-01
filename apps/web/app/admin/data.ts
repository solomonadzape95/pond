// Sample data for the /admin design prototype.
// Every figure is fictional, deterministic, and internally consistent at a
// 30-day window. Nothing here is fetched; the page must stay render-only.

export type Tone = "signal" | "mint" | "rose" | "amber" | "ink" | "faint";

export type Metric = {
  label: string;
  value: string;
  unit?: string;
  note: string;
  tone: Tone;
  spark: number[];
};

export const sections = [
  { id: "overview", index: "01", label: "overview" },
  { id: "growth", index: "02", label: "growth" },
  { id: "engagement", index: "03", label: "engagement" },
  { id: "content", index: "04", label: "content" },
  { id: "sync", index: "05", label: "sync health" },
  { id: "retention", index: "06", label: "retention" },
  { id: "live", index: "07", label: "live" },
] as const;

export const overviewMetrics: Metric[] = [
  {
    label: "ponds / boards",
    value: "9,482",
    note: "+642 this month",
    tone: "mint",
    spark: [6700, 7050, 7310, 7600, 7890, 8120, 8400, 8640, 8890, 9120, 9300, 9482],
  },
  {
    label: "drops, all time",
    value: "94,612",
    note: "+6,849 in 30d",
    tone: "signal",
    spark: [61200, 64800, 68400, 71100, 74200, 76900, 80100, 83200, 86400, 89200, 91800, 94612],
  },
  {
    label: "active users / 30d",
    value: "862",
    note: "+4.1% vs prior 30d",
    tone: "mint",
    spark: [702, 718, 731, 744, 752, 763, 780, 798, 812, 826, 842, 862],
  },
  {
    label: "searches / 30d",
    value: "18,340",
    note: "+11.8% vs prior 30d",
    tone: "signal",
    spark: [12400, 12980, 13410, 13820, 14310, 14980, 15540, 16010, 16620, 17240, 17900, 18340],
  },
  {
    label: "sync success / 30d",
    value: "99.43",
    unit: "%",
    note: "−0.07 pp · 387 fail",
    tone: "amber",
    spark: [99.61, 99.58, 99.49, 99.52, 99.44, 99.47, 99.38, 99.46, 99.5, 99.41, 99.36, 99.43],
  },
  {
    label: "ciphertext storage",
    value: "12.4",
    unit: "gb",
    note: "+1.4 gb / 30d",
    tone: "ink",
    spark: [10.7, 10.9, 11.1, 11.2, 11.4, 11.5, 11.7, 11.8, 12.0, 12.1, 12.3, 12.4],
  },
];

export const activity = {
  xLabels: ["nov 02", "nov 07", "nov 12", "nov 17", "nov 22", "nov 27", "dec 01"],
  drops: [
    182, 204, 219, 198, 176, 238, 264, 221, 208, 214, 229, 201, 188, 252, 278, 239, 218, 232,
    246, 211, 196, 261, 287, 248, 236, 242, 257, 224, 207, 273,
  ],
  users: [
    301, 318, 327, 306, 294, 342, 361, 329, 311, 320, 334, 308, 296, 348, 368, 336, 314, 326, 339,
    310, 302, 352, 369, 341, 331, 337, 349, 316, 303, 358,
  ],
  peak: "287 / nov 23",
  median: "229",
  total: "6,849",
};

export const providerSplit = [
  { label: "google", value: 58.2, detail: "747", tone: "signal" as Tone },
  { label: "github", value: 28.6, detail: "367", tone: "mint" as Tone },
  { label: "email", value: 13.2, detail: "170", tone: "amber" as Tone },
];

export const surfaceSplit = [
  { label: "extension", value: 74, detail: "capture", tone: "signal" as Tone },
  { label: "dashboard", value: 22, detail: "retrieval", tone: "mint" as Tone },
  { label: "mobile web", value: 4, detail: "read only", tone: "faint" as Tone },
];

export const browserSplit = [
  { label: "chrome", value: 62, tone: "signal" as Tone },
  { label: "firefox", value: 19, tone: "mint" as Tone },
  { label: "safari", value: 13, tone: "amber" as Tone },
  { label: "edge", value: 6, tone: "faint" as Tone },
];

export const deviceSplit = [
  { label: "desktop", value: 84, tone: "signal" as Tone },
  { label: "mobile", value: 11, tone: "mint" as Tone },
  { label: "tablet", value: 5, tone: "amber" as Tone },
];

export const topDomains = [
  { domain: "github.com", drops: 8942, share: 9.5 },
  { domain: "x.com", drops: 6480, share: 6.8 },
  { domain: "youtube.com", drops: 5132, share: 5.4 },
  { domain: "arxiv.org", drops: 4870, share: 5.1 },
  { domain: "linear.app", drops: 3441, share: 3.6 },
  { domain: "figma.com", drops: 3208, share: 3.4 },
  { domain: "developer.mozilla.org", drops: 2980, share: 3.1 },
  { domain: "substack.com", drops: 2415, share: 2.6 },
  { domain: "nytimes.com", drops: 2104, share: 2.2 },
  { domain: "news.ycombinator.com", drops: 1896, share: 2.0 },
];

export const topTags = [
  { tag: "design", count: 4802, size: "xl" },
  { tag: "rust", count: 3560, size: "l" },
  { tag: "local-first", count: 2880, size: "l" },
  { tag: "sqlite", count: 2714, size: "l" },
  { tag: "typography", count: 2401, size: "m" },
  { tag: "agents", count: 2298, size: "m" },
  { tag: "color", count: 2141, size: "m" },
  { tag: "privacy", count: 1982, size: "m" },
  { tag: "audio", count: 1760, size: "s" },
  { tag: "vector-search", count: 1604, size: "s" },
  { tag: "crdt", count: 1488, size: "s" },
  { tag: "postgres", count: 1406, size: "s" },
  { tag: "keyboard", count: 1288, size: "xs" },
  { tag: "systems", count: 1172, size: "xs" },
  { tag: "fonts", count: 1064, size: "xs" },
];

export const topWords = [
  { word: "design", count: 6214 },
  { word: "system", count: 5882 },
  { word: "guide", count: 4910 },
  { word: "build", count: 4620 },
  { word: "rust", count: 4431 },
  { word: "local", count: 3870 },
  { word: "app", count: 3702 },
  { word: "type", count: 3411 },
  { word: "color", count: 3280 },
  { word: "agent", count: 3041 },
  { word: "open", count: 2980 },
  { word: "search", count: 2860 },
];

type BoardEvent = {
  time: string;
  board: string;
  event: string;
  surface: string;
  detail: string;
  tone: Tone;
};

export const events: BoardEvent[] = [
  { time: "14:32:08", board: "bd_7f3a", event: "drop.created", surface: "ext / chrome", detail: "28.4 kb", tone: "signal" },
  { time: "14:31:52", board: "bd_2c91", event: "search.query", surface: "dashboard", detail: "q_len 18 · 0 results", tone: "amber" },
  { time: "14:31:37", board: "bd_a4e0", event: "card.open", surface: "dashboard", detail: "dwell 41s", tone: "mint" },
  { time: "14:31:09", board: "bd_7f3a", event: "sync.push", surface: "ext / chrome", detail: "48.2 kb", tone: "signal" },
  { time: "14:30:44", board: "bd_91bd", event: "sheet.open", surface: "dashboard", detail: "dwell 2m 12s", tone: "mint" },
  { time: "14:30:21", board: "bd_c820", event: "related.click", surface: "dashboard", detail: "via tag", tone: "mint" },
  { time: "14:29:58", board: "bd_2c91", event: "sync.pull", surface: "dashboard", detail: "31 records", tone: "signal" },
  { time: "14:29:31", board: "bd_a4e0", event: "drop.created", surface: "ext / firefox", detail: "22.1 kb", tone: "signal" },
  { time: "14:28:55", board: "bd_5f17", event: "search.query", surface: "dashboard", detail: "q_len 9 · 6 results", tone: "mint" },
  { time: "14:28:20", board: "bd_7f3a", event: "presence.heartbeat", surface: "dashboard", detail: "idle 8s", tone: "faint" },
  { time: "14:27:44", board: "bd_0d6e", event: "sync.retry", surface: "ext / chrome", detail: "attempt 2", tone: "rose" },
  { time: "14:27:12", board: "bd_e31a", event: "drop.updated", surface: "ext / chrome", detail: "tags changed", tone: "signal" },
  { time: "14:26:38", board: "bd_63c4", event: "auth.start", surface: "dashboard", detail: "provider github", tone: "amber" },
  { time: "14:25:59", board: "bd_b7f2", event: "pond.connected", surface: "dashboard", detail: "source invite", tone: "mint" },
];

export const growth = {
  newPonds: "642",
  newPondsDelta: "+15.7% vs prior 30d",
  landingToFirstDrop: "1.06%",
  worstStep: "−81.2%",
  worstStepLabel: "auth start → pond connected",
  inviteShare: "11%",
  weeklyPonds: [82, 95, 110, 126, 118, 132, 146, 159, 146, 156, 166, 174],
  weeklyLabels: ["sep 08", "sep 22", "oct 06", "oct 20", "nov 03", "nov 17", "nov 30"],
  funnel: [
    {
      index: "01",
      label: "landing views",
      note: "first session on /",
      value: "48,210",
      ofPrev: "—",
      ofAll: "100%",
      width: 100,
      tone: "ink" as Tone,
    },
    {
      index: "02",
      label: "dive-ins",
      note: "search focus / first scroll",
      value: "12,840",
      ofPrev: "26.6%",
      ofAll: "26.6%",
      width: 26.6,
      tone: "signal" as Tone,
    },
    {
      index: "03",
      label: "auth starts",
      note: "google · github · email",
      value: "3,412",
      ofPrev: "26.6%",
      ofAll: "7.08%",
      width: 26.6,
      tone: "signal" as Tone,
    },
    {
      index: "04",
      label: "pond connected",
      note: "sync code issued",
      value: "642",
      ofPrev: "18.8%",
      ofAll: "1.33%",
      width: 18.8,
      tone: "rose" as Tone,
    },
    {
      index: "05",
      label: "first drop",
      note: "within 7 days",
      value: "513",
      ofPrev: "79.9%",
      ofAll: "1.06%",
      width: 79.9,
      tone: "mint" as Tone,
    },
  ],
  timeToFirstDrop: [
    { label: "< 1 min", value: 64 },
    { label: "1–5 min", value: 21 },
    { label: "5–60 min", value: 10 },
    { label: "> 1 hr", value: 5 },
  ],
  providers: [
    { label: "google", connected: 385, share: 60, firstDrop: 83.9, drops: 323, tone: "signal" as Tone },
    { label: "github", connected: 180, share: 28, firstDrop: 78.3, drops: 141, tone: "mint" as Tone },
    { label: "email", connected: 77, share: 12, firstDrop: 63.6, drops: 49, tone: "amber" as Tone },
  ],
  referrers: [
    { source: "direct", ponds: 218, share: 34, firstDrop: 80, w4: 36 },
    { source: "github.com", ponds: 116, share: 18, firstDrop: 88, w4: 47 },
    { source: "x.com", ponds: 83, share: 13, firstDrop: 72, w4: 28 },
    { source: "pond invite", ponds: 71, share: 11, firstDrop: 92, w4: 55 },
    { source: "google", ponds: 58, share: 9, firstDrop: 58, w4: 22 },
    { source: "news.ycombinator", ponds: 45, share: 7, firstDrop: 66, w4: 31 },
    { source: "other", ponds: 51, share: 8, firstDrop: 50, w4: 20 },
  ],
};

export const engagement = {
  dau: "328",
  wau: "697",
  mau: "862",
  ratio: "38.1%",
  weekly: {
    labels: ["sep 14", "sep 28", "oct 12", "oct 26", "nov 09", "nov 23", "nov 30"],
    wau: [512, 528, 541, 557, 549, 573, 590, 582, 611, 638, 664, 697],
    mau: [702, 718, 731, 744, 752, 763, 780, 792, 804, 821, 842, 862],
  },
  interactions: [
    { label: "card opens", value: 42180, tone: "signal" as Tone },
    { label: "searches", value: 18340, tone: "mint" as Tone },
    { label: "related-drop clicks", value: 12608, tone: "mint" as Tone },
    { label: "sheet opens", value: 9440, tone: "signal" as Tone },
    { label: "map pans", value: 6214, tone: "amber" as Tone },
    { label: "tag filters", value: 5806, tone: "amber" as Tone },
  ],
  sessions: [
    { label: "< 1m", value: 28 },
    { label: "1–3m", value: 31 },
    { label: "3–10m", value: 24 },
    { label: "10–30m", value: 12 },
    { label: "30m+", value: 5 },
  ],
  sessionStats: { median: "4m 18s", p90: "18m 42s" },
  searchTerms: [
    { term: "design system", count: 842, delta: "+12%" },
    { term: "rust async", count: 611, delta: "+8%" },
    { term: "local first", count: 588, delta: "+19%" },
    { term: "sqlite wal", count: 420, delta: "+3%" },
    { term: "color tokens", count: 388, delta: "+7%" },
    { term: "vector search", count: 344, delta: "+14%" },
    { term: "audio latency", count: 301, delta: "−2%" },
    { term: "crdt", count: 278, delta: "+5%" },
    { term: "agent memory", count: 264, delta: "+22%" },
    { term: "self hosted", count: 251, delta: "+6%" },
  ],
  searchQuality: [
    { label: "searches / session", value: "3.2" },
    { label: "zero-result rate", value: "8.4%", tone: "amber" as Tone },
    { label: "result click-through", value: "61.2%", tone: "mint" as Tone },
    { label: "repeat queries", value: "14.6%" },
  ],
};

export const content = {
  categories: [
    { label: "design & interface", value: 26491, share: 28 },
    { label: "software & tools", value: 22708, share: 24 },
    { label: "research & papers", value: 15138, share: 16 },
    { label: "reading & essays", value: 11353, share: 12 },
    { label: "video & talks", value: 7569, share: 8 },
    { label: "products & shopping", value: 6623, share: 7 },
    { label: "audio & music", value: 4730, share: 5 },
  ],
  coverage: {
    preview: 62.4,
    previewCount: "59,038",
    notes: 21.4,
    noteCount: "20,247",
    selections: 8.9,
    selectionCount: "8,420",
    tagged: 97.2,
    duplicates: 0.68,
    duplicateCount: "643",
    optIn: 29,
  },
  previewFields: [
    { label: "og:image", value: 62.4 },
    { label: "favicon", value: 88.1 },
    { label: "description", value: 76.3 },
    { label: "og:title", value: 91.2 },
  ],
  tags: topTags,
  words: topWords,
};

export const syncHealth = {
  rate: "99.43",
  jobs: "68,294",
  ok: "67,907",
  failed: 387,
  p50: "84",
  p95: "412",
  p99: "1,240",
  volumes: [
    2140, 2210, 2264, 2152, 2088, 2380, 2442, 2290, 2184, 2246, 2322, 2160, 2102, 2428, 2510,
    2340, 2208, 2276, 2364, 2192, 2140, 2440, 2488, 2312, 2246, 2260, 2380, 2168, 2112, 2450,
  ],
  failures: [
    8, 11, 9, 14, 7, 18, 16, 12, 9, 13, 15, 10, 8, 17, 22, 15, 11, 12, 16, 9, 8, 19, 21, 14, 12,
    11, 17, 10, 9, 14,
  ],
  failureReasons: [
    { reason: "network timeout", count: 159, share: 41 },
    { reason: "cursor gap", count: 89, share: 23 },
    { reason: "auth expired", count: 62, share: 16 },
    { reason: "payload > 2 mb", count: 35, share: 9 },
    { reason: "server 5xx", count: 27, share: 7 },
    { reason: "conflict", count: 15, share: 4 },
  ],
  latency: [
    { label: "< 50ms", value: 39, tone: "mint" as Tone },
    { label: "50–100ms", value: 32, tone: "mint" as Tone },
    { label: "100–250ms", value: 18, tone: "signal" as Tone },
    { label: "250–500ms", value: 7, tone: "amber" as Tone },
    { label: "500ms–1s", value: 3, tone: "rose" as Tone },
    { label: "> 1s", value: 1, tone: "rose" as Tone },
  ],
  beats: Array.from({ length: 72 }, (_, i) => {
    if ([18, 33, 34, 41, 57, 58, 59, 66].includes(i)) return 2 as const;
    if ([5, 6, 17, 32, 40, 50, 56, 60, 65, 70].includes(i)) return 1 as const;
    return 0 as const;
  }),
  payload: {
    bytes: "1.84 gb",
    push: "34.2 kb",
    pull: "96.4 kb",
    retries: "1.2%",
    activeDay: "302",
    activeMonth: "1,102",
    active24h: "287",
  },
  storage: [10.7, 10.9, 11.1, 11.2, 11.4, 11.5, 11.7, 11.8, 12.0, 12.1, 12.3, 12.4],
  incident:
    "nov 30 · 13:59–14:21 utc · p95 reached 1.82s after a cursor backlog. queue drained, no records lost.",
};

export const retention = {
  cohorts: [
    {
      label: "oct 06",
      size: 118,
      weeks: [100, 47, 32, 26, 21, 16, 11],
    },
    {
      label: "oct 13",
      size: 132,
      weeks: [100, 50, 33, 25, 21, 17, 13],
    },
    {
      label: "oct 20",
      size: 146,
      weeks: [100, 46, 31, 23, 19, 15, null],
    },
    {
      label: "oct 27",
      size: 159,
      weeks: [100, 52, 35, 27, 22, null, null],
    },
    {
      label: "nov 03",
      size: 146,
      weeks: [100, 48, 34, 24, null, null, null],
    },
    {
      label: "nov 10",
      size: 156,
      weeks: [100, 53, 36, null, null, null, null],
    },
    {
      label: "nov 17",
      size: 166,
      weeks: [100, 55, null, null, null, null, null],
    },
    {
      label: "nov 24",
      size: 174,
      weeks: [100, null, null, null, null, null, null],
    },
  ],
  returning: {
    d7: "54%",
    d30: "41%",
    resurrected: "7.8%",
    spark: [46, 47, 48, 48, 50, 51, 52, 52, 53, 54, 54, 54],
  },
  activationEffect: [
    { label: "first drop < 1h", value: 58, note: "n = 2,104" },
    { label: "first drop 1–24h", value: 39, note: "n = 908" },
    { label: "never first drop", value: 11, note: "n = 3,718" },
  ],
  bySource: [
    { label: "direct", n: 218, firstDrop: 80, w4: 36 },
    { label: "github", n: 116, firstDrop: 88, w4: 47 },
    { label: "x.com", n: 83, firstDrop: 72, w4: 28 },
    { label: "pond invite", n: 71, firstDrop: 92, w4: 55 },
    { label: "google", n: 58, firstDrop: 58, w4: 22 },
    { label: "hacker news", n: 45, firstDrop: 66, w4: 31 },
    { label: "other", n: 51, firstDrop: 50, w4: 20 },
  ],
  byProvider: [
    { label: "google", n: 385, firstDrop: 84, w4: 36 },
    { label: "github", n: 180, firstDrop: 78, w4: 33 },
    { label: "email", n: 77, firstDrop: 64, w4: 22 },
  ],
};

export const live = {
  activeNow: "63",
  eventsPerMin: "24",
  lastEvent: "2s",
  activeBoards: [
    { board: "bd_7f3a", drops: 18, sync: "2s ago", status: "ok" },
    { board: "bd_2c91", drops: 7, sync: "16s ago", status: "ok" },
    { board: "bd_a4e0", drops: 12, sync: "37s ago", status: "ok" },
    { board: "bd_91bd", drops: 4, sync: "1m ago", status: "ok" },
    { board: "bd_0d6e", drops: 9, sync: "2m ago", status: "retry" },
    { board: "bd_e31a", drops: 2, sync: "4m ago", status: "ok" },
  ],
  guards: [
    {
      state: "ok",
      label: "ciphertext audit",
      body: "0 plaintext fields across the last 10,000 stored records.",
      meta: "12:00 utc",
    },
    {
      state: "warn",
      label: "latency budget",
      body: "p95 crossed the 350ms budget for 12 min. Recovered; no data loss.",
      meta: "nov 30",
    },
    {
      state: "info",
      label: "content signals",
      body: "29% of ponds opt into aggregate events. Panels never show drop text.",
      meta: "coverage",
    },
    {
      state: "empty",
      label: "failure window",
      body: "No failed sync jobs in the last 6 hours. Last retry: bd_0d6e.",
      meta: "clear",
    },
  ],
};
