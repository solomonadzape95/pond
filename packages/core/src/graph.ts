import { cosineSimilarity, modelOf } from "./embedding";
import type { GraphData, GraphEdge, GraphNode, Pin } from "./types";

const COLORS = ["#d9ff6b", "#ff8a5b", "#7cc7ff", "#f2c7ff", "#ffd36e", "#a6f0c6", "#ff9eb5", "#c7b8ff"];

const colorFor = (tags: string[]): string => {
  const first = tags[0];
  if (!first) return "#d8d2c4";
  const seed = [...first].reduce((sum, char) => sum + char.charCodeAt(0), 0);
  return COLORS[seed % COLORS.length] ?? "#d8d2c4";
};

export const buildGraph = (pins: Pin[], maxSemanticNeighbors = 2): GraphData => {
  const visible = pins.filter((pin) => !pin.deleted);
  const nodes: GraphNode[] = visible.map((pin) => ({
    id: pin.id,
    label: pin.title || pin.domain,
    domain: pin.domain,
    tags: pin.tags,
    size: 1,
    color: colorFor(pin.tags),
  }));
  const byId = new Map(visible.map((pin) => [pin.id, pin]));
  const edges = new Map<string, GraphEdge>();

  const byTag = new Map<string, string[]>();
  for (const pin of visible) {
    for (const tag of new Set(pin.tags)) {
      const group = byTag.get(tag) ?? [];
      group.push(pin.id);
      byTag.set(tag, group);
    }
  }
  for (const ids of byTag.values()) {
    // A tag group is a path, not a clique. This keeps the map readable and
    // prevents one popular tag from producing O(n^2) edges.
    for (let i = 1; i < ids.length; i += 1) {
      const left = ids[i - 1]!;
      const right = ids[i]!;
      const [source, target] = left < right ? [left, right] : [right, left];
      const key = `tag:${source}:${target}`;
      const existing = edges.get(key);
      if (existing) existing.weight += 0.5;
      else edges.set(key, { source, target, weight: 0.5, kind: "tag" });
    }
  }

  const semanticPins = visible.length > 1200 ? visible.slice(0, 800) : visible;
  for (const pin of semanticPins) {
    if (!pin.embedding?.length) continue;
    const neighbors = semanticPins
      .filter(
        (other) => other.id !== pin.id && other.embedding?.length && modelOf(other) === modelOf(pin),
      )
      .map((other) => ({ id: other.id, score: cosineSimilarity(pin.embedding ?? [], other.embedding ?? []) }))
      .filter((neighbor) => neighbor.score > 0.18)
      .sort((a, b) => b.score - a.score)
      .slice(0, maxSemanticNeighbors);
    for (const neighbor of neighbors) {
      const [source, target] = pin.id < neighbor.id ? [pin.id, neighbor.id] : [neighbor.id, pin.id];
      const key = `semantic:${source}:${target}`;
      const existing = edges.get(key);
      if (existing) existing.weight = Math.max(existing.weight, neighbor.score);
      else edges.set(key, { source, target, weight: neighbor.score, kind: "semantic" });
    }
  }

  return {
    nodes,
    edges: [...edges.values()].filter((edge) => byId.has(edge.source) && byId.has(edge.target)),
  };
};
