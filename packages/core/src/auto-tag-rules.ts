/**
 * Linkding-inspired auto-tagging rules.
 *
 * Rules are plain text, one per line:
 *   <url-pattern> <tag1> <tag2> ...
 * Quoted tags may contain spaces; blank lines and comments are ignored.
 */

export type AutoTagRule = {
  pattern: string;
  tags: string[];
  line: number;
};

type ParsedPattern = {
  host: string;
  hostIsSubdomain: boolean;
  path: string;
  query: Array<[string, string]>;
  fragment: string;
};

const tokenizeRuleLine = (line: string): string[] => {
  const tokens: string[] = [];
  let i = 0;

  while (i < line.length) {
    while (i < line.length && /\s/.test(line[i]!)) i++;
    if (i >= line.length) break;
    // A `#` at a token boundary starts a trailing comment.
    if (line[i] === "#") break;

    let token = "";
    let quote: string | null = null;
    while (i < line.length && (quote !== null || !/\s/.test(line[i]!))) {
      const ch = line[i]!;
      if (quote) {
        if (ch === "\\" && i + 1 < line.length) {
          token += line[i + 1]!;
          i += 2;
          continue;
        }
        if (ch === quote) {
          quote = null;
          i++;
          continue;
        }
        token += ch;
        i++;
        continue;
      }
      if (ch === '"' || ch === "'") {
        quote = ch;
        i++;
        continue;
      }
      token += ch;
      i++;
    }
    if (token) tokens.push(token);
  }

  return tokens;
};

const parsePattern = (pattern: string): ParsedPattern | null => {
  let candidate = pattern.trim();
  if (!candidate) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(candidate)) {
    candidate = `https://${candidate.replace(/^\/+/, "")}`;
  }

  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    return null;
  }

  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (!host) return null;

  const labels = host.split(".").filter(Boolean);
  const path = url.pathname && url.pathname !== "/" ? url.pathname.toLowerCase() : "";
  const query: Array<[string, string]> = [];
  for (const [key, value] of url.searchParams.entries()) query.push([key, value]);
  const fragment = url.hash ? url.hash.slice(1).toLowerCase() : "";

  return {
    host,
    hostIsSubdomain: labels.length >= 3,
    path,
    query,
    fragment,
  };
};

const parseRulesInternal = (
  script: string,
): Array<{ rule: AutoTagRule; parsed: ParsedPattern }> => {
  const rules: Array<{ rule: AutoTagRule; parsed: ParsedPattern }> = [];
  const lines = script.split(/\r?\n/);

  for (let index = 0; index < lines.length; index++) {
    const tokens = tokenizeRuleLine(lines[index] ?? "");
    if (tokens.length < 2) continue;

    const pattern = tokens[0]!;
    const parsed = parsePattern(pattern);
    if (!parsed) continue;

    rules.push({
      rule: { pattern, tags: tokens.slice(1), line: index + 1 },
      parsed,
    });
  }

  return rules;
};

export const parseAutoTagRules = (script: string): AutoTagRule[] =>
  parseRulesInternal(script).map(({ rule }) => rule);

const matchesParsedPattern = (parsed: ParsedPattern, url: URL): boolean => {
  const host = url.hostname.toLowerCase().replace(/\.$/, "");

  if (parsed.hostIsSubdomain) {
    if (host !== parsed.host) return false;
  } else if (host !== parsed.host && !host.endsWith(`.${parsed.host}`)) {
    return false;
  }

  if (parsed.path) {
    const pathname = url.pathname.toLowerCase();
    if (parsed.path.endsWith("/")) {
      if (!pathname.startsWith(parsed.path)) return false;
    } else if (pathname !== parsed.path && !pathname.startsWith(`${parsed.path}/`)) {
      return false;
    }
  }

  if (parsed.query.length > 0) {
    const entries: Array<[string, string]> = [];
    for (const [key, value] of url.searchParams.entries()) {
      entries.push([key.toLowerCase(), value.toLowerCase()]);
    }

    for (const [rawKey, rawValue] of parsed.query) {
      const key = rawKey.toLowerCase();
      const matches = entries.filter(([entryKey]) => entryKey === key);
      if (matches.length === 0) return false;

      const value = rawValue.toLowerCase();
      if (value !== "" && !matches.some(([, entryValue]) => entryValue === value)) {
        return false;
      }
    }
  }

  if (parsed.fragment) {
    const fragment = url.hash ? url.hash.slice(1).toLowerCase() : "";
    if (!fragment.startsWith(parsed.fragment)) return false;
  }

  return true;
};

/**
 * Returns the deduplicated, lowercased tags of every rule matching `url`,
 * in rule and tag order.
 */
export const matchAutoTagRules = (script: string, url: string): string[] => {
  let target: URL;
  try {
    target = new URL(url);
  } catch {
    return [];
  }
  if (target.protocol !== "http:" && target.protocol !== "https:") return [];

  const tags: string[] = [];
  const seen = new Set<string>();

  for (const { rule, parsed } of parseRulesInternal(script)) {
    if (!matchesParsedPattern(parsed, target)) continue;
    for (const rawTag of rule.tags) {
      const tag = rawTag.trim().toLowerCase();
      if (!tag || seen.has(tag)) continue;
      seen.add(tag);
      tags.push(tag);
    }
  }

  return tags;
};
