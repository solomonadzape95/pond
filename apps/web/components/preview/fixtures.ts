export type PreviewPinData = {
  initial: string;
  domain: string;
  time: string;
  title: string;
  summary?: string;
  tags: string[];
  note?: string;
};

export type PreviewPinVariant = "default" | "paper" | "pending" | "bare" | "note";

export type WallPin = PreviewPinData & {
  variant: PreviewPinVariant;
  caption: string;
};

export const wallPins: WallPin[] = [
  {
    variant: "default",
    caption: "default",
    initial: "A",
    domain: "are.na",
    time: "2h ago",
    title: "Designing for the long now",
    summary:
      "A channel about patient interfaces, archival instincts, and the quiet infrastructure behind digital memory.",
    tags: ["design", "interface", "research"],
  },
  {
    variant: "paper",
    caption: "selected / paper",
    initial: "S",
    domain: "stripe.com",
    time: "today",
    title: "The garden and the stream",
    summary:
      "Two ways of organizing knowledge: curated spaces that grow slowly, and feeds that keep moving. The wall sits closer to the garden.",
    tags: ["systems", "reading"],
  },
  {
    variant: "pending",
    caption: "pending",
    initial: "N",
    domain: "newyorker.com",
    time: "just now",
    title: "The cost of frictionless",
    summary: "Reading the page. The title is in; the summary and tags are still arriving.",
    tags: [],
  },
  {
    variant: "bare",
    caption: "no-summary",
    initial: "D",
    domain: "dense-discovery.com",
    time: "yesterday",
    title: "A pattern language for quiet tools",
    tags: ["reading", "tools"],
  },
  {
    variant: "note",
    caption: "note",
    initial: "P",
    domain: "papers.ssrn.com",
    time: "3d ago",
    title: "Attention, evidence, and the archive",
    note: "The pond is a record of what you meant to return to.",
    tags: ["attention", "archive"],
  },
  {
    variant: "default",
    caption: "default / long",
    initial: "M",
    domain: "mit.edu",
    time: "last week",
    title: "What the map remembers",
    summary:
      "An investigation into spatial memory, the metaphors we borrow from cartography, and why a pin is more useful than a bookmark when the collection gets large enough to have a shape.",
    tags: ["map", "memory", "research"],
  },
];

export const popupPage = {
  title: "Designing for the long now",
  host: "are.na",
  note: "A calmer model for keeping references.",
  tags: ["design", "research", "reading"],
  syncCode: "pinboard://b_74f2c9a1.h7m2q8",
  boardUrl: "https://wall.local",
};
