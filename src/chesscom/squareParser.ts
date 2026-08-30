import type { File, Square } from "../game/types.js";

const FILES: Readonly<Record<string, File>> = {
  "1": "a",
  "2": "b",
  "3": "c",
  "4": "d",
  "5": "e",
  "6": "f",
  "7": "g",
  "8": "h",
};

const SQUARE_CLASS = /^square-([1-8])([1-8])$/;

export function parseSquareClass(value: string): Square | null {
  const match = SQUARE_CLASS.exec(value);
  if (match === null) return null;

  const file = FILES[match[1] ?? ""];
  const rank = match[2];
  if (file === undefined || rank === undefined) return null;

  return `${file}${rank}` as Square;
}

export function parseSquareFromClassList(classes: Iterable<string>): Square | null {
  const squares: Square[] = [];
  for (const className of classes) {
    const square = parseSquareClass(className);
    if (square !== null) squares.push(square);
  }

  return squares.length === 1 ? squares[0] ?? null : null;
}
