import type {
  CapturedPieceCount,
  CapturedPiecesSnapshot,
  CapturablePieceType,
} from "./capturedPiecesReader.js";
import type { BoardDiffResult } from "../game/diffBoardSnapshots.js";
import type {
  BoardSnapshot,
  Color,
  LogicalMoveEvent,
  PieceState,
  PieceType,
} from "../game/types.js";

export interface BoardPieceCounts {
  readonly white: number;
  readonly black: number;
  readonly total: number;
}

interface ComparableCrossCheck {
  readonly boardMissing: readonly CapturedPieceCount[];
  readonly capturedDom: readonly CapturedPieceCount[];
  readonly scores: readonly number[];
}

export type CapturedPiecesCrossCheck =
  | ({ readonly kind: "match" } & ComparableCrossCheck)
  | ({ readonly kind: "mismatch" } & ComparableCrossCheck & {
    readonly boardCounts: BoardPieceCounts;
  })
  | {
    readonly kind: "unavailable";
    readonly reason:
      | "captured-pieces-not-found"
      | "captured-pieces-incomplete"
      | "non-standard-inventory";
  };

export type CapturedPiecesMismatch = Extract<CapturedPiecesCrossCheck, { readonly kind: "mismatch" }>;

const COLORS = ["white", "black"] as const;
const PIECE_DISPLAY: readonly {
  readonly type: PieceType;
  readonly code: string;
}[] = [
  { type: "king", code: "K" },
  { type: "queen", code: "Q" },
  { type: "rook", code: "R" },
  { type: "bishop", code: "B" },
  { type: "knight", code: "N" },
  { type: "pawn", code: "P" },
];
const CAPTURABLE_ORDER = ["pawn", "knight", "bishop", "rook", "queen"] as const;
const INITIAL_COUNTS: Readonly<Record<CapturablePieceType, number>> = {
  pawn: 8,
  knight: 2,
  bishop: 2,
  rook: 2,
  queen: 1,
};

export function countBoardPieces(snapshot: BoardSnapshot): BoardPieceCounts {
  let white = 0;
  let black = 0;
  for (const piece of snapshot.pieces) {
    if (piece.color === "white") white++;
    else black++;
  }
  return { white, black, total: white + black };
}

function countLine(counts: BoardPieceCounts): string {
  return `white=${counts.white} black=${counts.black} total=${counts.total}`;
}

function pieceSquares(
  snapshot: BoardSnapshot,
  color: Color,
  type: PieceType,
): string {
  const squares = snapshot.pieces
    .filter((piece) => piece.color === color && piece.type === type)
    .map((piece) => piece.square)
    .sort((left, right) => left.localeCompare(right));
  return squares.length === 0 ? "-" : squares.join(",");
}

export function formatSnapshotDiagnostics(snapshot: BoardSnapshot): string {
  const counts = countBoardPieces(snapshot);
  const lines = [
    "Snapshot synchronized",
    `total: ${counts.total}`,
    `white: ${counts.white}`,
    `black: ${counts.black}`,
  ];

  for (const color of COLORS) {
    lines.push(`${color} pieces:`);
    for (const display of PIECE_DISPLAY) {
      lines.push(`${display.code}: ${pieceSquares(snapshot, color, display.type)}`);
    }
  }
  return lines.join("\n");
}

function comparePieceStates(left: PieceState, right: PieceState): number {
  return left.square.localeCompare(right.square)
    || left.color.localeCompare(right.color)
    || left.type.localeCompare(right.type);
}

function formatPiece(piece: PieceState): string {
  return `${piece.color} ${piece.type} ${piece.square}`;
}

function formatPieces(pieces: readonly PieceState[]): string {
  if (pieces.length === 0) return "none";
  return [...pieces].sort(comparePieceStates).map(formatPiece).join(", ");
}

export function formatDiffDiagnostics(
  previous: BoardSnapshot,
  current: BoardSnapshot,
  diff: Exclude<BoardDiffResult, { readonly kind: "none" }>,
): string {
  let removed = "none";
  let moved = "unavailable";
  let added = "none";
  let classification: string = diff.kind;

  if (diff.kind === "move") {
    moved = `${diff.color} ${diff.piece} ${diff.from} -> ${diff.to}`;
  } else if (diff.kind === "capture") {
    removed = `${diff.captured.color} ${diff.captured.piece} ${diff.captured.square}`;
    moved = `${diff.color} ${diff.piece} ${diff.from} -> ${diff.to}`;
  } else {
    removed = formatPieces(diff.removed);
    added = formatPieces(diff.added);
    classification = `resync (${diff.reason})`;
  }

  return [
    "Board diff",
    `Previous: ${countLine(countBoardPieces(previous))}`,
    `Current: ${countLine(countBoardPieces(current))}`,
    `Removed: ${removed}`,
    `Moved: ${moved}`,
    `Added: ${added}`,
    `Classification: ${classification}`,
  ].join("\n");
}

export function formatMoveDiagnostics(
  event: LogicalMoveEvent,
  current: BoardSnapshot,
): string {
  const pieces = countLine(countBoardPieces(current));
  if (event.kind === "move") {
    return `Move detected: ${event.from} -> ${event.to}; pieces: ${pieces}`;
  }
  return `Capture detected: ${event.from}x${event.to}; captured: ${event.captured.color} ${event.captured.piece}; pieces: ${pieces}`;
}

function inventoryKey(color: Color, piece: CapturablePieceType): string {
  return `${color}:${piece}`;
}

function sortCapturedCounts(
  counts: readonly CapturedPieceCount[],
): CapturedPieceCount[] {
  return [...counts].sort((left, right) => (
    COLORS.indexOf(left.color) - COLORS.indexOf(right.color)
    || CAPTURABLE_ORDER.indexOf(left.piece) - CAPTURABLE_ORDER.indexOf(right.piece)
  ));
}

function missingFromBoard(snapshot: BoardSnapshot): CapturedPieceCount[] | null {
  const kings: Record<Color, number> = { white: 0, black: 0 };
  const present = new Map<string, number>();
  for (const piece of snapshot.pieces) {
    if (piece.type === "king") {
      kings[piece.color]++;
      continue;
    }
    const type = piece.type as CapturablePieceType;
    const key = inventoryKey(piece.color, type);
    present.set(key, (present.get(key) ?? 0) + 1);
  }
  if (kings.white !== 1 || kings.black !== 1) return null;

  const missing: CapturedPieceCount[] = [];
  for (const color of COLORS) {
    for (const piece of CAPTURABLE_ORDER) {
      const count = present.get(inventoryKey(color, piece)) ?? 0;
      const initial = INITIAL_COUNTS[piece];
      if (count > initial) return null;
      if (count < initial) missing.push({ color, piece, count: initial - count });
    }
  }
  return missing;
}

function aggregateCapturedDom(snapshot: CapturedPiecesSnapshot): CapturedPieceCount[] {
  const totals = new Map<string, CapturedPieceCount>();
  for (const group of snapshot.groups) {
    for (const entry of group.pieces) {
      const key = inventoryKey(entry.color, entry.piece);
      const existing = totals.get(key);
      totals.set(key, {
        color: entry.color,
        piece: entry.piece,
        count: (existing?.count ?? 0) + entry.count,
      });
    }
  }
  return sortCapturedCounts([...totals.values()]);
}

function sameCapturedCounts(
  left: readonly CapturedPieceCount[],
  right: readonly CapturedPieceCount[],
): boolean {
  return left.length === right.length && left.every((entry, index) => {
    const other = right[index];
    return other !== undefined
      && entry.color === other.color
      && entry.piece === other.piece
      && entry.count === other.count;
  });
}

function hasCombinedInventoryExcess(
  boardMissing: readonly CapturedPieceCount[],
  capturedDom: readonly CapturedPieceCount[],
): boolean {
  const missingByPiece = new Map(
    boardMissing.map((entry) => [inventoryKey(entry.color, entry.piece), entry.count]),
  );
  return capturedDom.some((entry) => (
    entry.count > (missingByPiece.get(inventoryKey(entry.color, entry.piece)) ?? 0)
  ));
}

export function compareCapturedPieces(
  board: BoardSnapshot,
  captured: CapturedPiecesSnapshot,
): CapturedPiecesCrossCheck {
  if (captured.groups.length === 0) {
    return { kind: "unavailable", reason: "captured-pieces-not-found" };
  }
  if (captured.groups.length !== 2) {
    return { kind: "unavailable", reason: "captured-pieces-incomplete" };
  }
  const boardMissing = missingFromBoard(board);
  if (boardMissing === null) {
    return { kind: "unavailable", reason: "non-standard-inventory" };
  }

  const capturedDom = aggregateCapturedDom(captured);
  if (hasCombinedInventoryExcess(boardMissing, capturedDom)) {
    return { kind: "unavailable", reason: "non-standard-inventory" };
  }
  const scores = captured.groups
    .map((group) => group.score)
    .filter((score): score is number => score !== null);
  const comparable = { boardMissing, capturedDom, scores };
  return sameCapturedCounts(boardMissing, capturedDom)
    ? { kind: "match", ...comparable }
    : { kind: "mismatch", boardCounts: countBoardPieces(board), ...comparable };
}

function formatCapturedCounts(counts: readonly CapturedPieceCount[]): string {
  if (counts.length === 0) return "none";
  return counts.map((entry) => `${entry.color} ${entry.piece}=${entry.count}`).join(", ");
}

function formatScores(scores: readonly number[]): string {
  if (scores.length === 0) return "unavailable";
  return scores.map((score) => score > 0 ? `+${score}` : String(score)).join(", ");
}

export function formatStateMismatch(result: CapturedPiecesMismatch): string {
  return [
    "State mismatch",
    `board snapshot: ${countLine(result.boardCounts)}`,
    `missing from board: ${formatCapturedCounts(result.boardMissing)}`,
    `captured-pieces DOM: ${formatCapturedCounts(result.capturedDom)}`,
    `scores: ${formatScores(result.scores)}`,
    "reason: captured-pieces and board snapshot disagree at snapshot time (secondary signal; DOM may lag)",
  ].join("\n");
}
