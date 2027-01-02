import type { Pin } from "./types";
import { domainOf } from "./canonical";
import { cosineSimilarity, embeddingText, hashedEmbedding } from "./embedding";

export type TagDefinition = {
  label: string;
  aliases: string[];
};

export const TAG_REGISTRY: TagDefinition[] = [
  { label: "web design", aliases: ["web design", "webdesign", "website design", "web dev", "webdev", "web development", "frontend"] },
  { label: "dark mode", aliases: ["dark mode", "dark theme", "dark ui", "dark design", "night mode", "black theme"] },
  { label: "typography", aliases: ["typography", "typeface", "font", "fonts", "type design", "lettering"] },
  { label: "minimal", aliases: ["minimal", "minimalism", "minimalist", "clean design", "simple design"] },
  { label: "brutalist", aliases: ["brutalist", "brutalism", "raw web", "anti design"] },
  { label: "portfolio", aliases: ["portfolio", "personal site", "personal website", "case study", "case studies"] },
  { label: "animation", aliases: ["animation", "animated", "motion", "motion design", "transition", "micro interaction"] },
  { label: "3d", aliases: ["3d", "three js", "threejs", "webgl", "shader", "shaders", "blender"] },
  { label: "color", aliases: ["color", "colour", "palette", "color palette", "colour palette", "gradient", "gradients"] },
  { label: "layout", aliases: ["layout", "grid", "grids", "spacing", "composition"] },
  { label: "branding", aliases: ["branding", "brand identity", "identity design", "logo", "logos"] },
  { label: "illustration", aliases: ["illustration", "illustrations", "drawing", "art", "artist"] },
  { label: "photography", aliases: ["photography", "photo", "photos", "photographer"] },
  { label: "ai", aliases: ["ai", "artificial intelligence", "llm", "llms", "machine learning", "ml", "generative ai", "agent", "agents"] },
  { label: "dev tools", aliases: ["dev tools", "developer tools", "developer tool", "programming", "code", "coding", "api", "apis"] },
  { label: "product", aliases: ["product", "product design", "product management", "startup", "startups", "saas"] },
  { label: "writing", aliases: ["writing", "writer", "essay", "essays", "blog", "blogging", "newsletter"] },
  { label: "architecture", aliases: ["architecture", "architect", "building", "buildings", "interior", "interiors"] },
  { label: "fashion", aliases: ["fashion", "clothing", "apparel", "streetwear", "style"] },
  { label: "music", aliases: ["music", "song", "songs", "album", "albums", "sound", "audio"] },
  { label: "film", aliases: ["film", "films", "movie", "movies", "cinema", "video", "videos"] },
  { label: "games", aliases: ["game", "games", "gaming", "game design", "video game"] },
  { label: "marketing", aliases: ["marketing", "growth", "advertising", "ads", "copywriting"] },
  { label: "business", aliases: ["business", "company", "companies", "entrepreneur", "entrepreneurship", "venture"] },
  { label: "research", aliases: ["research", "paper", "papers", "study", "studies", "academic"] },
  { label: "learning", aliases: ["learning", "education", "course", "courses", "tutorial", "tutorials"] },
  { label: "accessibility", aliases: ["accessibility", "a11y", "inclusive design", "screen reader"] },
  { label: "performance", aliases: ["performance", "speed", "core web vitals", "optimization", "optimisation"] },
  { label: "mobile", aliases: ["mobile", "ios", "android", "app", "apps", "responsive"] },
  { label: "fintech", aliases: ["fintech", "finance", "payments", "payment", "banking", "trading"] },
  { label: "crypto", aliases: ["crypto", "web3", "blockchain", "solana", "ethereum", "defi", "onchain"] },
  { label: "prediction markets", aliases: ["prediction market", "prediction markets", "polymarket", "kalshi", "forecasting", "odds"] },
  { label: "robotics", aliases: ["robotics", "robot", "robots", "humanoid", "automation"] },
  { label: "data viz", aliases: ["data viz", "data visualization", "dataviz", "chart", "charts", "dashboard", "dashboards"] },
  { label: "open source", aliases: ["open source", "opensource", "github", "repository"] },
  { label: "icons", aliases: ["icon", "icons", "iconography", "symbol", "symbols"] },
  { label: "landing page", aliases: ["landing page", "landing pages", "homepage", "hero section"] },
  { label: "ecommerce", aliases: ["ecommerce", "e commerce", "shop", "shopping", "store", "storefront"] },
  { label: "inspiration", aliases: ["inspiration", "inspo", "curated", "curation", "gallery", "showcase"] },
  { label: "tools", aliases: ["tool", "tools", "utility", "utilities", "app"] },
  { label: "space", aliases: ["space", "spatial", "interior design", "furniture"] },

  // Software & web engineering
  { label: "react", aliases: ["react", "reactjs", "react js", "react hooks", "react component", "react components"] },
  { label: "nextjs", aliases: ["nextjs", "next js", "next js app router", "next js pages router"] },
  { label: "vue", aliases: ["vue", "vuejs", "vue js", "nuxt", "nuxtjs"] },
  { label: "svelte", aliases: ["svelte", "sveltekit", "svelte kit"] },
  { label: "typescript", aliases: ["typescript", "type script", "type safety", "typed javascript"] },
  { label: "javascript", aliases: ["javascript", "ecmascript", "node js", "nodejs", "deno", "bun"] },
  { label: "python", aliases: ["python", "django", "flask", "fastapi", "pandas", "numpy"] },
  { label: "rust", aliases: ["rust", "rustlang", "rust language", "cargo", "crates"] },
  { label: "go", aliases: ["golang", "go lang", "go programming", "goroutine", "goroutines"] },
  { label: "css", aliases: ["css", "tailwind", "tailwindcss", "scss", "sass", "styled components", "css grid", "flexbox"] },
  { label: "svg", aliases: ["svg", "svgs", "vector graphics", "vector art", "svg animation", "svg path", "svg paths"] },
  { label: "databases", aliases: ["database", "databases", "sql", "postgres", "postgresql", "sqlite", "mysql", "mongodb", "redis", "supabase", "prisma"] },
  { label: "cloud", aliases: ["cloud", "cloud computing", "serverless", "aws", "gcp", "azure", "kubernetes", "vercel", "netlify", "terraform"] },
  { label: "devops", aliases: ["devops", "ci cd", "cicd", "deployment", "deploy", "deployments", "infrastructure", "observability", "sre"] },
  { label: "docker", aliases: ["docker", "container", "containers", "containerized", "dockerfile", "docker compose"] },
  { label: "security", aliases: ["security", "cybersecurity", "cyber security", "infosec", "encryption", "vulnerability", "vulnerabilities", "zero trust"] },
  { label: "privacy", aliases: ["privacy", "private", "end to end encryption", "e2ee", "gdpr", "data privacy", "surveillance"] },
  { label: "cli", aliases: ["cli", "command line", "terminal", "shell", "tui", "bash", "zsh", "console"] },
  { label: "browser", aliases: ["browser", "browsers", "chrome", "firefox", "safari", "webkit", "devtools", "browser devtools"] },
  { label: "extension", aliases: ["extension", "extensions", "browser extension", "chrome extension", "plugin", "plugins", "addon", "add ons"] },
  { label: "api", aliases: ["api", "apis", "rest api", "graphql", "rest", "webhook", "webhooks", "endpoint", "endpoints"] },
  { label: "sdk", aliases: ["sdk", "sdks", "client library", "api client", "developer kit"] },
  { label: "frontend", aliases: ["frontend", "front end", "frontend development", "ui engineering", "client side"] },
  { label: "backend", aliases: ["backend", "back end", "backend development", "server side", "serverless functions"] },
  { label: "testing", aliases: ["testing", "test", "tests", "unit test", "unit tests", "vitest", "jest", "playwright", "cypress", "tdd", "e2e", "integration tests"] },
  { label: "documentation", aliases: ["documentation", "docs", "doc", "readme", "manual", "spec", "specification", "reference docs"] },
  { label: "saas", aliases: ["saas", "software as a service", "web app", "web application", "b2b", "b2b software"] },
  { label: "analytics", aliases: ["analytics", "tracking", "metrics", "telemetry", "insights", "statistics", "stats", "instrumentation"] },
  { label: "auth", aliases: ["auth", "authentication", "authorization", "oauth", "login", "sign in", "signup", "jwt", "sso", "passkey", "passkeys"] },
  { label: "components", aliases: ["component", "components", "ui components", "component library", "headless ui", "ui primitives"] },
  { label: "design systems", aliases: ["design system", "design systems", "storybook", "design tokens", "ui kit"] },

  // AI, data & science
  { label: "agents", aliases: ["agents", "ai agents", "agentic", "agentic ai", "autonomous agents", "multi agent", "mcp", "agent workflows"] },
  { label: "voice ai", aliases: ["voice ai", "voice assistant", "voice agents", "speech", "text to speech", "tts", "speech recognition", "whisper", "voice cloning"] },
  { label: "machine learning", aliases: ["machine learning", "deep learning", "neural network", "neural networks", "pytorch", "tensorflow", "model training", "fine tuning", "embeddings"] },
  { label: "data", aliases: ["data", "dataset", "datasets", "data analysis", "data science", "data engineering", "etl", "data pipeline", "data pipelines"] },
  { label: "science", aliases: ["science", "scientific", "physics", "biology", "chemistry", "astronomy", "neuroscience", "genomics"] },
  { label: "math", aliases: ["math", "maths", "mathematics", "algebra", "geometry", "calculus", "number theory", "topology"] },
  { label: "hardware", aliases: ["hardware", "device", "devices", "iot", "embedded", "microcontroller", "arduino", "raspberry pi", "pcb", "electronics"] },
  { label: "climate", aliases: ["climate", "climate change", "climate tech", "sustainability", "sustainable", "renewable energy", "carbon", "green energy", "solar"] },
  { label: "health", aliases: ["health", "healthcare", "health tech", "medical", "medicine", "fitness", "wellness", "mental health", "biotech"] },

  // Work, startups & content
  { label: "hackathon", aliases: ["hackathon", "hackathons", "hack", "buildathon", "devpost", "hack week", "bounty"] },
  { label: "careers", aliases: ["career", "careers", "jobs", "job", "hiring", "hiring board", "job board", "recruiting", "recruitment", "internship", "internships"] },
  { label: "startups", aliases: ["startup", "startups", "start up", "start ups", "early stage", "seed stage", "mvp"] },
  { label: "founders", aliases: ["founder", "founders", "cofounder", "co founder", "cofounders", "founding team", "y combinator", "solo founder"] },
  { label: "vc", aliases: ["vc", "vcs", "venture capital", "venture capitalist", "angel investor", "seed round", "funding round", "series a", "fundraising"] },
  { label: "seo", aliases: ["seo", "search engine optimization", "search engine optimisation", "serp", "backlinks", "keyword research"] },
  { label: "productivity", aliases: ["productivity", "workflow", "workflows", "task management", "note taking", "notes app", "todo", "to do", "gtd", "time management", "organize"] },
  { label: "reading", aliases: ["reading", "read later", "bookmark", "bookmarks", "bookmarking", "readlist", "reading list"] },
  { label: "books", aliases: ["book", "books", "ebook", "ebooks", "novel", "novels", "publishing", "literature"] },
  { label: "news", aliases: ["news", "headlines", "breaking news", "daily brief", "current events"] },
  { label: "newsletter", aliases: ["newsletter", "newsletters", "email newsletter", "substack", "beehiiv", "email digest"] },
  { label: "community", aliases: ["community", "communities", "forum", "forums", "discord", "meetup", "membership", "members"] },
  { label: "reference", aliases: ["reference", "wiki", "encyclopedia", "encyclopaedia", "lookup", "cheat sheet", "cheatsheet", "glossary", "handbook"] },
  { label: "tutorial", aliases: ["tutorial", "tutorials", "how to", "howto", "walkthrough", "step by step", "crash course", "lesson", "lessons"] },
  { label: "guide", aliases: ["guide", "guides", "playbook", "roadmap", "checklist", "primer", "introduction"] },
  { label: "template", aliases: ["template", "templates", "boilerplate", "starter kit", "starter", "theme", "themes", "scaffold"] },
  { label: "library", aliases: ["library", "libraries", "package", "packages", "npm", "pypi", "crate", "module", "modules", "toolkit"] },
  { label: "framework", aliases: ["framework", "frameworks", "meta framework", "fullstack", "full stack", "tech stack"] },
  { label: "video", aliases: ["video", "videos", "youtube", "vimeo", "clip", "clips", "screencast", "webinar", "video player"] },
  { label: "podcast", aliases: ["podcast", "podcasts", "episode", "episodes", "listen", "audio show", "podcast episode"] },
  { label: "social", aliases: ["social", "social media", "twitter", "instagram", "linkedin", "mastodon", "bluesky", "tiktok", "threads", "social network"] },
  { label: "travel", aliases: ["travel", "traveling", "travelling", "trip", "trips", "destination", "destinations", "flights", "hotels", "tourism", "city guide"] },
  { label: "food", aliases: ["food", "recipe", "recipes", "cooking", "cook", "restaurant", "restaurants", "cuisine", "baking", "coffee", "drinks"] },
];

const normalize = (value: string): string =>
  value
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

const aliasesByLabel = new Map(
  TAG_REGISTRY.map((tag) => [tag.label, tag.aliases.map(normalize)]),
);

const escapeRegex = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const phraseMatches = (haystack: string, phrase: string): boolean =>
  new RegExp(`(^|[^a-z0-9])${escapeRegex(phrase)}([^a-z0-9]|$)`).test(haystack);

const VERB_BUILDING =
  /(^| )building (?:a|an|the|our|your|my|their|his|her|this|that|these|those|new|better|modern|fast|scalable|products?|software|tools?|apps?|teams?|ai|copilots?)(?= |$)/g;

const aliasMatches = (field: string, alias: string): boolean => {
  if (alias !== "building") return phraseMatches(field, alias);
  // "building a startup" is a verb, not architecture.
  return phraseMatches(field.replace(VERB_BUILDING, " "), alias);
};

export const canonicalTag = (value: string): string | null => {
  const needle = normalize(value);
  if (!needle) return null;
  // Prefer an exact topic label over legacy broad aliases ("video" over the
  // old "film" alias, "agents" over "ai", and so on).
  for (const tag of TAG_REGISTRY) {
    if (normalize(tag.label) === needle) return tag.label;
  }
  for (const tag of TAG_REGISTRY) {
    if (aliasesByLabel.get(tag.label)?.some((alias) => alias === needle)) return tag.label;
  }
  return null;
};

export type TagInput = Pick<
  Pin,
  "title" | "description" | "selection" | "note" | "url" | "domain"
> & {
  keywords?: string[];
  headings?: string;
  pageType?: string;
  bodyText?: string;
};

const BODY_TEXT_LIMIT = 4000;
const KEYWORDS_TEXT_LIMIT = 600;

const GENERAL_STOPWORDS = [
  "a", "about", "above", "after", "again", "against", "all", "also", "am", "an", "and", "any",
  "are", "as", "at", "be", "because", "been", "before", "being", "below", "between", "both",
  "but", "by", "can", "cannot", "could", "did", "do", "does", "doing", "done", "down", "during",
  "each", "either", "else", "etc", "even", "ever", "every", "few", "for", "from", "further",
  "get", "gets", "getting", "go", "goes", "going", "got", "had", "has", "have", "having", "he",
  "her", "here", "hers", "herself", "him", "himself", "his", "how", "however", "i", "if", "in",
  "into", "is", "it", "its", "itself", "just", "least", "less", "let", "like", "likely", "make",
  "makes", "making", "many", "may", "me", "might", "more", "most", "much", "must", "my",
  "myself", "near", "need", "needs", "neither", "never", "no", "nor", "not", "now", "of", "off",
  "often", "on", "once", "one", "only", "or", "other", "others", "our", "ours", "ourselves",
  "out", "over", "own", "per", "perhaps", "please", "quite", "rather", "really", "same",
  "shall", "she", "should", "since", "so", "some", "still", "such", "than", "that", "the",
  "their", "theirs", "them", "themselves", "then", "there", "therefore", "these", "they",
  "this", "those", "though", "through", "thus", "to", "too", "toward", "under", "until", "up",
  "upon", "us", "use", "used", "using", "usually", "very", "via", "was", "way", "we", "well",
  "were", "what", "when", "where", "whether", "which", "while", "who", "whom", "whose", "why",
  "will", "with", "within", "without", "would", "yet", "you", "your", "yours", "yourself",
];

const BOILERPLATE_WORDS = [
  "home", "homepage", "welcome", "login", "log", "sign", "signup", "signin", "register",
  "account", "click", "read", "page", "pages", "site", "website", "official", "best", "free",
  "new", "today", "loading", "load", "moment", "cookies", "cookie", "privacy", "terms",
  "contact", "menu", "search", "skip", "content", "copyright", "reserved", "rights", "inc",
  "llc", "ltd", "corp", "www", "http", "https", "com", "org", "net", "app", "dev", "xyz", "io",
  "co", "html", "htm", "php", "jpg", "jpeg", "png", "gif", "webp", "pdf", "share", "save",
  "subscribe", "follow", "followers", "view", "views", "open", "close", "toggle", "nav",
  "navigation", "footer", "header", "sidebar", "main", "section", "posted", "author",
  "published", "updated", "min", "mins", "comments", "comment", "reply", "likes", "like",
  "advertisement", "sponsored", "enable", "javascript", "support", "help", "faq", "policy",
  "policies", "built", "powered", "explore", "discover", "learn", "start", "join", "try", "see",
  "show", "showing", "results", "result", "sort", "filter", "filters", "next", "previous",
  "prev", "back", "top", "tweet", "email", "advert", "ads",
];

const FALLBACK_STOPWORDS = new Set([...GENERAL_STOPWORDS, ...BOILERPLATE_WORDS]);

type DomainRule = {
  hosts: string[];
  tags: Array<[string, number]>;
};

const DOMAIN_RULES: DomainRule[] = [
  { hosts: ["github.com", "gitlab.com"], tags: [["open source", 24], ["dev tools", 20]] },
  { hosts: ["devpost.com", "lu.ma"], tags: [["hackathon", 24], ["events", 19]] },
  { hosts: ["ycombinator.com"], tags: [["startups", 24], ["founders", 20]] },
  { hosts: ["news.ycombinator.com"], tags: [["tech", 24], ["discussion", 20]] },
  { hosts: ["youtube.com", "youtu.be", "vimeo.com"], tags: [["video", 24]] },
  { hosts: ["x.com", "twitter.com"], tags: [["social", 22]] },
  { hosts: ["substack.com"], tags: [["writing", 21], ["newsletter", 20]] },
  { hosts: ["medium.com", "dev.to", "hashnode.dev"], tags: [["writing", 22]] },
  { hosts: ["arxiv.org", "scholar.google.com"], tags: [["research", 24]] },
  { hosts: ["figma.com"], tags: [["design systems", 22], ["web design", 19]] },
  {
    hosts: ["dribbble.com", "behance.net", "awwwards.com", "siteinspire.com", "readymag.com", "are.na", "cargo.site"],
    tags: [["web design", 22], ["inspiration", 19]],
  },
  { hosts: ["npmjs.com", "pypi.org", "crates.io"], tags: [["library", 22], ["dev tools", 19]] },
  { hosts: ["huggingface.co"], tags: [["ai", 24], ["open source", 19]] },
  { hosts: ["vercel.com", "render.com", "fly.io", "cloudflare.com", "aws.amazon.com"], tags: [["cloud", 23]] },
  { hosts: ["linear.app", "notion.so", "obsidian.md"], tags: [["productivity", 23], ["tools", 19]] },
  { hosts: ["wikipedia.org"], tags: [["reference", 24]] },
  { hosts: ["reddit.com"], tags: [["community", 22]] },
  { hosts: ["spotify.com", "soundcloud.com"], tags: [["music", 23]] },
  { hosts: ["crunchbase.com"], tags: [["startups", 22], ["business", 19]] },
  { hosts: ["docs.google.com"], tags: [["productivity", 22], ["docs", 20]] },
];

const PATH_RULES: Record<string, Array<[string, number]>> = {
  docs: [["documentation", 21]],
  doc: [["documentation", 21]],
  documentation: [["documentation", 21]],
  reference: [["documentation", 21]],
  references: [["documentation", 21]],
  api: [["api", 21]],
  apis: [["api", 21]],
  blog: [["writing", 21]],
  blogs: [["writing", 21]],
  posts: [["writing", 21]],
  post: [["writing", 21]],
  articles: [["writing", 21]],
  article: [["writing", 21]],
  essays: [["writing", 21]],
  essay: [["writing", 21]],
  careers: [["careers", 21]],
  career: [["careers", 21]],
  jobs: [["careers", 21]],
  job: [["careers", 21]],
  hiring: [["careers", 21]],
  pricing: [["saas", 21], ["product", 18]],
  features: [["saas", 21], ["product", 18]],
  showcase: [["inspiration", 21]],
  gallery: [["inspiration", 21]],
  examples: [["inspiration", 21]],
  example: [["inspiration", 21]],
  tutorials: [["tutorial", 21], ["learning", 18]],
  tutorial: [["tutorial", 21], ["learning", 18]],
  guides: [["tutorial", 21], ["learning", 18]],
  guide: [["tutorial", 21], ["learning", 18]],
  learn: [["tutorial", 21], ["learning", 18]],
  learning: [["tutorial", 21], ["learning", 18]],
  projects: [["portfolio", 21]],
  project: [["portfolio", 21]],
};

const hostMatches = (host: string, suffix: string): boolean =>
  host === suffix || host.endsWith(`.${suffix}`);

const hostnameOf = (pin: Pick<TagInput, "url" | "domain">): string => {
  const raw = (pin.domain || domainOf(pin.url || "") || "").toLowerCase().trim();
  return raw.replace(/^www\./, "");
};

const pathnameOf = (rawUrl: string | undefined): string => {
  if (!rawUrl) return "";
  try {
    return new URL(rawUrl).pathname.toLowerCase();
  } catch {
    const withoutProtocol = rawUrl.replace(/^[a-z][a-z0-9+.-]*:\/\//i, "");
    const slash = withoutProtocol.indexOf("/");
    if (slash === -1) return "";
    return (withoutProtocol.slice(slash).split(/[?#]/)[0] ?? "").toLowerCase();
  }
};

const isCleanKeyword = (cleaned: string): boolean => {
  if (cleaned.length < 3 || cleaned.length > 24) return false;
  const tokens = cleaned.split(" ").filter(Boolean);
  if (tokens.length < 1 || tokens.length > 2) return false;
  return tokens.every(
    (token) =>
      token.length >= 2 &&
      /[a-z]/.test(token) &&
      !/^\d+$/.test(token) &&
      !FALLBACK_STOPWORDS.has(token),
  );
};

const usableFallbackWord = (word: string): boolean => {
  if (word.length < 3 || word.length > 20) return false;
  if (!/[a-z]/.test(word)) return false;
  if (/^\d+$/.test(word)) return false;
  if (word.length <= 3 && /\d/.test(word)) return false;
  return !FALLBACK_STOPWORDS.has(word);
};

type KeyphraseCandidate = {
  phrase: string;
  score: number;
};

const fallbackKeyphrases = (pin: TagInput, bodyText: string): string[] => {
  const sources: Array<[string | undefined, number]> = [
    [pin.title, 3],
    [pin.headings, 2],
    [pin.description, 1.5],
    [pin.selection, 1.5],
    [pin.note, 2],
    [bodyText, 0.5],
  ];
  const candidates = new Map<string, { score: number; fields: Set<number> }>();
  const add = (phrase: string, weight: number, field: number) => {
    if (!phrase || phrase.length > 32) return;
    const entry = candidates.get(phrase) ?? { score: 0, fields: new Set<number>() };
    entry.score += weight;
    entry.fields.add(field);
    candidates.set(phrase, entry);
  };

  sources.forEach(([text, weight], fieldIndex) => {
    if (!text) return;
    const tokens = normalize(text).split(" ").filter(Boolean);
    for (let index = 0; index < tokens.length; index += 1) {
      const word = tokens[index]!;
      if (!usableFallbackWord(word)) continue;
      add(word, weight, fieldIndex);
      const next = tokens[index + 1];
      if (next && usableFallbackWord(next)) {
        add(`${word} ${next}`, weight * 1.15, fieldIndex);
      }
    }
  });

  return [...candidates.entries()]
    .map(([phrase, entry]): KeyphraseCandidate => ({
      phrase,
      score: entry.score + Math.max(0, entry.fields.size - 1) * 0.75,
    }))
    .sort((a, b) => b.score - a.score || a.phrase.localeCompare(b.phrase))
    .map((candidate) => candidate.phrase);
};

const overlapsTag = (existing: string, candidate: string): boolean => {
  if (existing === candidate) return true;
  if (existing.includes(candidate) || candidate.includes(existing)) return true;
  const existingWords = new Set(existing.split(" "));
  return candidate.split(" ").some((word) => existingWords.has(word));
};

const addScore = (scores: Map<string, number>, label: string, score: number): void => {
  const current = scores.get(label);
  if (current === undefined || score > current) scores.set(label, score);
};

export const extractTags = (pin: TagInput, limit = 6): string[] => {
  const safeLimit = Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : 6;
  if (safeLimit === 0) return [];

  const title = normalize(pin.title ?? "");
  const description = normalize(pin.description ?? "");
  const selection = normalize(pin.selection ?? "");
  const note = normalize(pin.note ?? "");
  const headings = normalize(pin.headings ?? "");
  const bodyRaw =
    typeof pin.bodyText === "string" ? pin.bodyText.slice(0, BODY_TEXT_LIMIT) : "";
  const body = normalize(bodyRaw);
  const keywordList = Array.isArray(pin.keywords) ? pin.keywords : [];
  const keywordsRaw = keywordList
    .filter((keyword): keyword is string => typeof keyword === "string")
    .join(" ")
    .slice(0, KEYWORDS_TEXT_LIMIT);
  const keywordsText = normalize(keywordsRaw);
  const url = normalize(pin.url ?? "");
  const host = hostnameOf(pin);
  const domainNormalized = normalize(host);
  const pathname = pathnameOf(pin.url);

  const scores = new Map<string, number>();

  // Layer 1a: crisp topic taxonomy, weighted by where the phrase appears.
  const weightedFields: Array<[string, number]> = [
    [title, 3],
    [headings, 2.6],
    [keywordsText, 2.3],
    [selection, 1.6],
    [note, 1.6],
    [description, 1.25],
    [body, 0.45],
    [url, 0.7],
    [domainNormalized, 0.9],
  ];

  for (const tag of TAG_REGISTRY) {
    const labelKey = normalize(tag.label);
    for (const alias of aliasesByLabel.get(tag.label) ?? []) {
      if (!alias) continue;
      const specificity =
        9 +
        Math.min(alias.length, 24) * 0.45 +
        (alias.includes(" ") ? 1.5 : 0) +
        (alias === labelKey ? 2 : 0);
      let best = 0;
      for (const [field, weight] of weightedFields) {
        if (!field || !aliasMatches(field, alias)) continue;
        const score = specificity * weight;
        if (score > best) best = score;
      }
      if (best > 0) addScore(scores, tag.label, best);
    }
  }

  // Layer 1b: domain classifier.
  const isHackerNews = host === "news.ycombinator.com" || host.endsWith(".news.ycombinator.com");
  for (const rule of DOMAIN_RULES) {
    if (isHackerNews && rule.hosts.includes("ycombinator.com")) continue;
    if (!rule.hosts.some((suffix) => hostMatches(host, suffix))) continue;
    for (const [label, score] of rule.tags) addScore(scores, label, score);
  }

  // Preserve the original lightweight domain hints as well.
  if (host.includes("dark")) addScore(scores, "dark mode", 22);
  if (
    host.includes("design") ||
    host.includes("dribbble") ||
    host.includes("behance") ||
    host.includes("awwwards")
  ) {
    addScore(scores, "web design", 21);
    addScore(scores, "inspiration", 18);
  }
  if (host.includes("font") || host.includes("type")) addScore(scores, "typography", 18);

  // Layer 1c: URL path classifier.
  const pathSegments = pathname.split("/").filter(Boolean);
  for (const segment of pathSegments) {
    const rule = PATH_RULES[segment];
    if (!rule) continue;
    for (const [label, score] of rule) addScore(scores, label, score);
  }

  // Layer 2: structured page metadata.
  for (const rawKeyword of keywordList) {
    if (typeof rawKeyword !== "string") continue;
    for (const part of rawKeyword.split(/[,;|]/)) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      const canonical = canonicalTag(trimmed);
      if (canonical) {
        addScore(scores, canonical, 22);
        continue;
      }
      const cleaned = normalize(trimmed);
      if (isCleanKeyword(cleaned)) addScore(scores, cleaned, 18);
    }
  }

  const pageType = normalize(pin.pageType ?? "").replace(/\s+/g, "");
  if (pageType) {
    if (pageType.includes("article") || pageType.includes("blogposting") || pageType.includes("posting")) {
      addScore(scores, "writing", 21);
      if (pageType.includes("news")) addScore(scores, "news", 18);
      if (pageType.includes("scholarly") || pageType.includes("research")) {
        addScore(scores, "research", 18);
      }
    }
    if (pageType.includes("video")) addScore(scores, "video", 21);
    if (
      pageType.includes("softwareapplication") ||
      pageType.includes("webapplication") ||
      pageType.includes("softwaresourcecode")
    ) {
      addScore(scores, "saas", 21);
      addScore(scores, "dev tools", 18);
    } else if (pageType.includes("product")) {
      addScore(scores, "product", 21);
    }
    if (pageType.includes("profile") || pageType.includes("person")) addScore(scores, "profile", 18);
    if (pageType.includes("news") && !pageType.includes("article")) addScore(scores, "news", 19);
  }

  const ranked = [...scores.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([label]) => label);
  const result = ranked.slice(0, safeLimit);

  // Layer 3: local keyphrase fallback when the taxonomy is too sparse.
  const minimum = Math.min(4, safeLimit);
  if (result.length < minimum) {
    for (const phrase of fallbackKeyphrases(pin, bodyRaw)) {
      if (result.length >= safeLimit) break;
      const canonical = canonicalTag(phrase);
      const tag = canonical ?? phrase;
      if (!tag || tag.length < 2) continue;
      if (result.some((existing) => overlapsTag(existing, tag))) continue;
      result.push(tag);
    }
  }

  return result;
};

const cleanPondTag = (value: unknown): string | null => {
  if (typeof value !== "string") return null;
  const cleaned = value.trim().toLowerCase().replace(/\s+/g, " ");
  if (!cleaned || !/[a-z0-9]/.test(cleaned)) return null;
  return cleaned.slice(0, 48);
};

const normalizePondDomain = (value: string | undefined): string =>
  (value ?? "").toLowerCase().trim().replace(/^www\./, "");

const candidateEmbeddingOf = (
  candidate: Pick<TagInput, "url" | "domain" | "title" | "description" | "selection" | "note">,
): number[] => {
  const domain = normalizePondDomain(candidate.domain || domainOf(candidate.url || ""));
  return hashedEmbedding(
    embeddingText({
      title: candidate.title ?? "",
      description: candidate.description ?? "",
      summary: "",
      tags: [],
      domain,
      note: candidate.note ?? "",
      selection: candidate.selection ?? "",
      url: candidate.url ?? "",
    }),
  );
};

export const suggestTagsFromPond = (
  candidate: Pick<TagInput, "url" | "domain" | "title" | "description" | "selection" | "note"> & {
    embedding?: number[];
  },
  existingPins: ReadonlyArray<Pick<Pin, "domain" | "tags" | "embedding" | "deleted">>,
  limit = 3,
): string[] => {
  const safeLimit = Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : 3;
  if (safeLimit === 0) return [];

  const candidateDomain = normalizePondDomain(
    candidate.domain || domainOf(candidate.url || ""),
  );
  const candidateEmbedding =
    candidate.embedding && candidate.embedding.length > 0
      ? candidate.embedding
      : candidateEmbeddingOf(candidate);

  const scores = new Map<string, number>();
  const add = (label: string, value: number) => {
    scores.set(label, (scores.get(label) ?? 0) + value);
  };

  const neighborTags = new Map<string, { count: number; maxSimilarity: number; sum: number }>();

  for (const pin of existingPins) {
    if (pin.deleted) continue;

    const pinDomain = normalizePondDomain(pin.domain);
    const pinTags = [
      ...new Set(
        (pin.tags ?? [])
          .map((tag) => cleanPondTag(tag))
          .filter((tag): tag is string => Boolean(tag)),
      ),
    ];
    if (pinTags.length === 0) continue;

    if (pinDomain && candidateDomain && pinDomain === candidateDomain) {
      for (const tag of pinTags) add(tag, 1.5);
    }

    if (
      pin.embedding &&
      pin.embedding.length > 0 &&
      pin.embedding.length === candidateEmbedding.length
    ) {
      const similarity = cosineSimilarity(candidateEmbedding, pin.embedding);
      if (similarity >= 0.35) {
        for (const tag of pinTags) {
          const entry = neighborTags.get(tag) ?? { count: 0, maxSimilarity: 0, sum: 0 };
          entry.count += 1;
          entry.maxSimilarity = Math.max(entry.maxSimilarity, similarity);
          entry.sum += similarity;
          neighborTags.set(tag, entry);
        }
      }
    }
  }

  for (const [tag, entry] of neighborTags) {
    if (entry.count >= 2 || entry.maxSimilarity >= 0.5) add(tag, entry.sum);
  }

  return [...scores.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, safeLimit)
    .map(([label]) => label);
};

export const tagCounts = (pins: Pin[]): Array<{ label: string; count: number }> => {
  const counts = new Map<string, number>();
  for (const pin of pins) {
    if (pin.deleted) continue;
    for (const tag of new Set(pin.tags)) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
};
