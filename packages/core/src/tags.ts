import type { Pin } from "./types";
import { domainOf } from "./canonical";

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

export const canonicalTag = (value: string): string | null => {
  const needle = normalize(value);
  if (!needle) return null;
  for (const tag of TAG_REGISTRY) {
    if (tag.label === needle) return tag.label;
    if (aliasesByLabel.get(tag.label)?.some((alias) => alias === needle)) return tag.label;
  }
  return null;
};

export const extractTags = (pin: Pick<Pin, "title" | "description" | "selection" | "note" | "url" | "domain">, limit = 6): string[] => {
  const title = normalize(pin.title);
  const body = normalize([pin.description, pin.selection, pin.note].filter(Boolean).join(" "));
  const url = normalize(pin.url);
  const domain = normalize(pin.domain || domainOf(pin.url));
  const haystack = `${title} ${body} ${url} ${domain}`.trim();
  const scores = new Map<string, number>();

  for (const tag of TAG_REGISTRY) {
    for (const alias of aliasesByLabel.get(tag.label) ?? []) {
      if (!alias) continue;
      if (!phraseMatches(haystack, alias)) continue;
      const score = alias.length + (phraseMatches(title, alias) ? 4 : 0) + (phraseMatches(domain, alias) ? 2 : 0);
      scores.set(tag.label, Math.max(scores.get(tag.label) ?? 0, score));
    }
  }

  // Domain-specific hints keep the most common cases useful without an LLM.
  if (domain.includes("dark")) scores.set("dark mode", Math.max(scores.get("dark mode") ?? 0, 8));
  if (domain.includes("design") || domain.includes("dribbble") || domain.includes("behance") || domain.includes("awwwards")) {
    scores.set("web design", Math.max(scores.get("web design") ?? 0, 7));
    scores.set("inspiration", Math.max(scores.get("inspiration") ?? 0, 5));
  }
  if (domain.includes("are na") || domain.includes("are.na") || domain.includes("readymag") || domain.includes("siteinspire") || domain.includes("cargo")) {
    scores.set("web design", Math.max(scores.get("web design") ?? 0, 7));
    scores.set("inspiration", Math.max(scores.get("inspiration") ?? 0, 7));
  }
  if (domain.includes("font") || domain.includes("type")) scores.set("typography", Math.max(scores.get("typography") ?? 0, 6));

  return [...scores.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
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
