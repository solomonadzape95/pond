import { canonicalizeUrl } from "./canonical";
import { stablePinId, type LocalPin, type PondPinStore } from "./store";

export type MergeLocalIntoPondOptions = {
  /** Pond-scoped store whose pins are being copied into the target. */
  source: PondPinStore;
  /** Pond-scoped store receiving the merged pins. */
  target: PondPinStore;
  /** Board (or local pond) id used to derive the target's stable pin ids. */
  targetBoardId: string;
};

/**
 * `merged` counts canonical URLs written to the target; `skipped` counts
 * source URLs already represented by an equal/newer target pin (or a target
 * tombstone). Running the merge twice therefore reports `merged: 0`.
 */
export type MergeLocalIntoPondResult = {
  merged: number;
  skipped: number;
};

type SourceGroup = {
  winner: LocalPin;
  tags: string[];
};

const unionTags = (lists: Array<readonly string[] | undefined>): string[] => {
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const list of lists) {
    for (const tag of list ?? []) {
      if (!tag || seen.has(tag)) continue;
      seen.add(tag);
      tags.push(tag);
    }
  }
  return tags;
};

const contentKey = (pin: LocalPin): string =>
  JSON.stringify([
    pin.url,
    pin.urlCanonical,
    pin.domain,
    pin.title,
    pin.description,
    pin.summary,
    pin.tags,
    pin.favicon ?? null,
    pin.image ?? null,
    pin.note ?? null,
    pin.selection ?? null,
    pin.embedding ?? null,
    pin.embeddingModel ?? null,
    pin.status,
    pin.createdAt,
    pin.updatedAt,
    pin.deleted ?? false,
    pin.id,
  ]);

/**
 * Collapses duplicate source URLs. The newest pin wins; tags from every
 * duplicate are preserved. Deleted source pins are not merged.
 */
const groupSourcePins = (pins: LocalPin[]): Map<string, SourceGroup> => {
  const groups = new Map<string, SourceGroup>();
  for (const pin of pins) {
    if (pin.deleted) continue;
    const urlCanonical = canonicalizeUrl(pin.urlCanonical || pin.url);
    const current = groups.get(urlCanonical);
    if (!current) {
      groups.set(urlCanonical, { winner: { ...pin, urlCanonical }, tags: [...pin.tags] });
      continue;
    }
    if (pin.updatedAt > current.winner.updatedAt) {
      current.winner = { ...pin, urlCanonical };
    }
    current.tags = unionTags([current.tags, pin.tags]);
  }
  return groups;
};

/**
 * Merges local drops into a target pond without touching the source.
 *
 * Dedupes by canonical URL, remaps ids to `stablePinId(targetBoardId, url)`,
 * unions tags, and keeps the newer `updatedAt` (a tie goes to the local side).
 * The written pin is dirty so the next sync pushes it. Idempotent: a second
 * run writes nothing and reports every URL as skipped.
 */
export const mergeLocalIntoPond = async ({
  source,
  target,
  targetBoardId,
}: MergeLocalIntoPondOptions): Promise<MergeLocalIntoPondResult> => {
  const boardId = targetBoardId.trim();
  if (!boardId) throw new Error("A target board id is required");

  const groups = groupSourcePins(await source.all());
  let merged = 0;
  let skipped = 0;

  for (const [urlCanonical, group] of groups) {
    const candidates = await target.db.pins
      .where("[pondId+urlCanonical]")
      .equals([target.pondId, urlCanonical])
      .toArray();
    const active = candidates.filter((pin) => !pin.deleted);

    // A target tombstone wins over local data; merging must not resurrect a
    // drop that was deliberately deleted from the target pond.
    if (!active.length) {
      if (candidates.length) {
        skipped += 1;
        continue;
      }
      const id = await stablePinId(boardId, urlCanonical);
      await target.put({
        ...group.winner,
        id,
        urlCanonical,
        pondId: target.pondId,
        tags: group.tags,
        dirty: 1,
      });
      merged += 1;
      continue;
    }

    const [targetWinner] = [...active].sort(
      (a, b) => b.updatedAt - a.updatedAt || (a.id < b.id ? -1 : 1),
    );
    if (!targetWinner) {
      skipped += 1;
      continue;
    }
    const localWins = group.winner.updatedAt >= targetWinner.updatedAt;
    const winner = localWins ? group.winner : targetWinner;
    const id = await stablePinId(boardId, urlCanonical);
    const next: LocalPin = {
      ...winner,
      id,
      urlCanonical,
      pondId: target.pondId,
      tags: unionTags([group.tags, ...active.map((pin) => pin.tags)]),
      dirty: 1,
    };
    delete next.deleted;

    const stableExisting = active.find((pin) => pin.id === id);
    const duplicates = active.filter((pin) => pin.id !== id);
    if (stableExisting && !duplicates.length && contentKey(next) === contentKey(stableExisting)) {
      skipped += 1;
      continue;
    }

    await target.put(next);
    // Consolidate legacy/random-id duplicates at the stable id. The winner's
    // content and the union of all tags are already in `next`.
    for (const duplicate of duplicates) await target.db.pins.delete(duplicate.id);
    merged += 1;
  }

  return { merged, skipped };
};
