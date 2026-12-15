import {
  embeddingText,
  keyphraseCandidates,
  mergeTags,
  pickKeyphrases,
  SEMANTIC_MODEL,
  touch,
  type LocalPin,
  type PondPinStore,
} from "@pinboard/core";
import { useEffect, useRef, useState } from "react";
import { embedTexts } from "./semantic";

const BATCH = 8;
const PHRASE_CHUNK = 64;
const MAX_TEXT = 1200;
const PAUSE_MS = 120;

export const needsUpgrade = (pin: LocalPin): boolean =>
  !pin.deleted && pin.embeddingModel !== SEMANTIC_MODEL;

/**
 * Re-embeds up to BATCH drops with the sentence model and adds KeyBERT tags.
 * A drop edited while its batch ran is left for the next pass. Upgraded drops
 * are marked dirty, so the new vectors sync (encrypted) to other devices and
 * they never recompute them.
 */
export const upgradeBatch = async (store: PondPinStore): Promise<number> => {
  const batch = (await store.all()).filter(needsUpgrade).slice(0, BATCH);
  if (!batch.length) return 0;

  const documents = await embedTexts(batch.map((pin) => embeddingText(pin).slice(0, MAX_TEXT)));

  const candidatesByPin = batch.map((pin) => keyphraseCandidates(pin));
  const phrases = [...new Set(candidatesByPin.flat())];
  const phraseVectors = new Map<string, number[]>();
  for (let index = 0; index < phrases.length; index += PHRASE_CHUNK) {
    const chunk = phrases.slice(index, index + PHRASE_CHUNK);
    const vectors = await embedTexts(chunk);
    chunk.forEach((phrase, offset) => phraseVectors.set(phrase, vectors[offset]!));
  }

  let written = 0;
  for (const [index, pin] of batch.entries()) {
    const vector = documents[index];
    if (!vector) continue;
    const candidates = candidatesByPin[index]!;
    const suggested = pickKeyphrases(
      vector,
      candidates,
      candidates.map((phrase) => phraseVectors.get(phrase)!),
    );
    const current = await store.get(pin.id);
    if (!current || current.updatedAt !== pin.updatedAt || current.deleted) continue;
    await store.put({
      ...current,
      embedding: vector,
      embeddingModel: SEMANTIC_MODEL,
      tags: mergeTags(current.tags, suggested),
      updatedAt: touch(current),
      dirty: 1,
    });
    written += 1;
  }
  return written;
};

/**
 * Upgrades the open pond in the background while the model is ready. New
 * drops are picked up as they arrive. Returns how many drops still use the
 * old word matcher.
 */
export const useSemanticUpgrade = (
  store: PondPinStore | null,
  pins: LocalPin[],
  ready: boolean,
): number => {
  const remaining = pins.filter(needsUpgrade).length;
  const running = useRef(false);
  const [failed, setFailed] = useState(0);

  useEffect(() => {
    if (!ready || !store || !remaining || running.current) return;
    running.current = true;
    let cancelled = false;
    void (async () => {
      try {
        while (!cancelled) {
          const written = await upgradeBatch(store);
          if (!written) break;
          await new Promise((resolve) => window.setTimeout(resolve, PAUSE_MS));
        }
      } catch {
        // The worker stopped or failed; try again shortly.
        window.setTimeout(() => setFailed((count) => count + 1), 5000);
      } finally {
        running.current = false;
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [ready, store, remaining, failed]);

  return remaining;
};

/** The sentence-model vector for the current query, once it is ready. */
export const useQueryVector = (query: string, ready: boolean): number[] | null => {
  const [result, setResult] = useState<{ query: string; vector: number[] } | null>(null);
  const trimmed = query.trim();

  useEffect(() => {
    if (!ready || !trimmed) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void embedTexts([trimmed])
        .then(([vector]) => {
          if (!cancelled && vector) setResult({ query: trimmed, vector });
        })
        .catch(() => undefined);
    }, 90);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [ready, trimmed]);

  return ready && result?.query === trimmed ? result.vector : null;
};
