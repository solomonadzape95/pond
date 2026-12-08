"use client";

import { useMemo } from "react";
import type { Pin } from "@pinboard/core";
import { DropCard } from "./drop-card";

type Props = {
  pins: Pin[];
  onOpen: (pin: Pin) => void;
};

type MarqueeCard = {
  key: string;
  pin: Pin;
  duplicate: boolean;
};

const MIN_RUN = 10;
const MAX_UNIQUE = 12;

const buildRun = (pins: Pin[]): Pin[] => {
  if (!pins.length) return [];

  const source =
    pins.length > MAX_UNIQUE
      ? [...pins].sort((a, b) => b.createdAt - a.createdAt).slice(0, MAX_UNIQUE)
      : pins;

  const target = Math.max(MIN_RUN, source.length);
  const run: Pin[] = [];

  while (run.length < target) {
    run.push(...source);
  }

  return run.slice(0, target);
};

const flagDuplicates = (run: Pin[]): MarqueeCard[] => {
  const seen = new Set<string>();

  return run.map((pin, index) => {
    const duplicate = seen.has(pin.id);
    seen.add(pin.id);
    return { key: `${pin.id}-${index}`, pin, duplicate };
  });
};

type RowProps = {
  cards: MarqueeCard[];
  reverse: boolean;
  onOpen: (pin: Pin) => void;
};

const MarqueeGroup = ({
  cards,
  copy,
  onOpen,
}: {
  cards: MarqueeCard[];
  copy: 0 | 1;
  onOpen: (pin: Pin) => void;
}) => (
  <div className="pond-marquee__group" data-copy={copy} aria-hidden={copy === 1 ? true : undefined}>
    {cards.map(({ key, pin, duplicate }) => (
      <DropCard
        key={copy === 1 ? `copy-${key}` : key}
        pin={pin}
        onOpen={onOpen}
        variant="marquee"
        duplicate={copy === 1 || duplicate}
      />
    ))}
  </div>
);

const MarqueeRow = ({ cards, reverse, onOpen }: RowProps) => (
  <div className={`pond-marquee__row ${reverse ? "pond-marquee__row--reverse" : ""}`}>
    <div className="pond-marquee__track">
      {reverse ? (
        <>
          <MarqueeGroup cards={cards} copy={1} onOpen={onOpen} />
          <MarqueeGroup cards={cards} copy={0} onOpen={onOpen} />
        </>
      ) : (
        <>
          <MarqueeGroup cards={cards} copy={0} onOpen={onOpen} />
          <MarqueeGroup cards={cards} copy={1} onOpen={onOpen} />
        </>
      )}
    </div>
  </div>
);

export const PondMarquee = ({ pins, onOpen }: Props) => {
  const cards = useMemo(() => flagDuplicates(buildRun(pins)), [pins]);

  if (!cards.length) {
    return (
      <section className="pond-marquee pond-marquee--empty" aria-label="Your drops">
        <p className="wall-mono">no drops yet</p>
      </section>
    );
  }

  return (
    <section className="pond-marquee" aria-label="Your drops">
      <MarqueeRow cards={cards} reverse={false} onOpen={onOpen} />
      <MarqueeRow cards={cards} reverse onOpen={onOpen} />
    </section>
  );
};
