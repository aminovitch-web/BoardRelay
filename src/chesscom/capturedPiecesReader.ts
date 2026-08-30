import type { Color, PieceType } from "../game/types.js";
import { SELECTORS } from "./selectors.js";

export type CapturablePieceType = Exclude<PieceType, "king">;

export interface CapturedPieceCount {
  readonly color: Color;
  readonly piece: CapturablePieceType;
  readonly count: number;
}

export interface CapturedPiecesGroup {
  readonly pieces: readonly CapturedPieceCount[];
  readonly score: number | null;
}

export interface CapturedPiecesSnapshot {
  readonly groups: readonly CapturedPiecesGroup[];
  readonly timestamp: number;
}

const CAPTURED_CLASS = /^(?:captured-pieces-)?([wb])-(?:(\d+)-)?(pawn|knight|bishop|rook|queen)s?$/;
const PIECE_TYPES = new Set<CapturablePieceType>(["pawn", "knight", "bishop", "rook", "queen"]);

export function parseCapturedPieceClass(value: string): CapturedPieceCount | null {
  const match = CAPTURED_CLASS.exec(value);
  if (match === null) return null;

  const colorCode = match[1];
  const count = match[2] === undefined ? 1 : Number.parseInt(match[2], 10);
  const piece = match[3] as CapturablePieceType | undefined;
  if (count < 1 || piece === undefined || !PIECE_TYPES.has(piece)) return null;

  return {
    color: colorCode === "w" ? "white" : "black",
    piece,
    count,
  };
}

export function parseCapturedScore(value: string): number | null {
  const normalized = value.trim();
  if (!/^[+-]?\d+$/.test(normalized)) return null;
  return Number.parseInt(normalized, 10);
}

function readGroup(component: Element): CapturedPiecesGroup {
  const pieces: CapturedPieceCount[] = [];
  for (const entry of component.querySelectorAll(SELECTORS.CAPTURED_ENTRY)) {
    for (const className of entry.classList) {
      const parsed = parseCapturedPieceClass(className);
      if (parsed !== null) pieces.push(parsed);
    }
  }

  const scoreElement = component.querySelector(SELECTORS.CAPTURED_SCORE);
  const score = scoreElement?.textContent === null || scoreElement?.textContent === undefined
    ? null
    : parseCapturedScore(scoreElement.textContent);

  return { pieces, score };
}

export function readCapturedPieces(
  root: ParentNode,
  timestamp = Date.now(),
): CapturedPiecesSnapshot {
  return {
    groups: Array.from(root.querySelectorAll(SELECTORS.CAPTURED), readGroup),
    timestamp,
  };
}
