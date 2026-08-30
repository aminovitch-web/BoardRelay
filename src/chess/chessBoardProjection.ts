import type { ChessJsColor, ChessJsPieceSymbol } from "./chessJs.js";
import type { Chess } from "./chessJs.js";
import { createBoardSnapshot } from "../game/boardSnapshot.js";
import type {
  BoardSnapshot,
  Color,
  PieceState,
  PieceType,
  Square,
} from "../game/types.js";

const COLORS: Readonly<Record<ChessJsColor, Color>> = {
  w: "white",
  b: "black",
};

const PIECE_TYPES: Readonly<Record<ChessJsPieceSymbol, PieceType>> = {
  p: "pawn",
  n: "knight",
  b: "bishop",
  r: "rook",
  q: "queen",
  k: "king",
};

export function projectChessBoard(chess: Chess, timestamp: number): BoardSnapshot {
  const pieces: PieceState[] = [];
  for (const rank of chess.board()) {
    for (const piece of rank) {
      if (piece === null) continue;
      pieces.push({
        color: COLORS[piece.color],
        type: PIECE_TYPES[piece.type],
        square: piece.square as Square,
      });
    }
  }
  return createBoardSnapshot(pieces, timestamp);
}
