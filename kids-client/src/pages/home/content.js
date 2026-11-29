import { Baby, BookOpenText, Cards, CubeFocus, GameController, Gift, PaintBrush, PencilSimple, PuzzlePiece, RocketLaunch, Shapes, Flask } from "@phosphor-icons/react";

/* `band` must match an age filter on the shop and books pages. */
export const AGES = [
  { range: "0–2", band: "0-2", label: "Little explorers", Icon: Baby, tone: "bg-sky-soft" },
  { range: "3–5", band: "3-5", label: "Curious starters", Icon: PaintBrush, tone: "bg-coral-soft" },
  { range: "6–8", band: "6-8", label: "Story lovers", Icon: BookOpenText, tone: "bg-sun-soft" },
  { range: "9–12", band: "9-12", label: "Big thinkers", Icon: RocketLaunch, tone: "bg-mint-soft" },
];

/* How each kind of product is shown. Only kinds the shop really has are listed. */
export const KINDS = {
  flash_cards: { label: "Flash cards", Icon: Cards, tone: "bg-sky-soft" },
  board_game: { label: "Board games", Icon: GameController, tone: "bg-grape-soft" },
  card_game: { label: "Card games", Icon: Shapes, tone: "bg-sun-soft" },
  puzzle: { label: "Puzzles", Icon: PuzzlePiece, tone: "bg-coral-soft" },
  toy: { label: "Toys", Icon: CubeFocus, tone: "bg-mint-soft" },
  learning_kit: { label: "Learning kits", Icon: Flask, tone: "bg-sky-soft" },
  art_craft: { label: "Art & craft", Icon: PaintBrush, tone: "bg-coral-soft" },
  stationery: { label: "Stationery", Icon: PencilSimple, tone: "bg-sun-soft" },
  other: { label: "More", Icon: Gift, tone: "bg-grape-soft" },
};
