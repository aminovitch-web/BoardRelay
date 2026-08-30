import { Chess } from "./chessJs.js";
import type {
  ChessJsMove,
  ChessJsPieceSymbol,
  ChessJsSquare,
} from "./chessJs.js";
import { projectChessBoard } from "./chessBoardProjection.js";
import type { CommittedChessMove } from "./chessTypes.js";
import { sameBoardPosition } from "../game/boardSnapshot.js";
import type {
  BoardSnapshot,
  Color,
  PieceType,
  Square,
} from "../game/types.js";

const COLORS: Readonly<Record<"w" | "b", Color>> = {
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

export interface LegalTransitionCandidate {
  readonly move: CommittedChessMove;
  readonly fenAfter: string;
  readonly board: BoardSnapshot;
}

export type CandidateSelection =
  | { readonly kind: "no-match" }
  | {
      readonly kind: "unique-match";
      readonly candidate: LegalTransitionCandidate;
    }
  | {
      readonly kind: "ambiguous";
      readonly candidates: readonly LegalTransitionCandidate[];
    };

export type LegalTransitionMatch =
  | { readonly kind: "unchanged" }
  | {
      readonly kind: "unique-match";
      readonly candidate: LegalTransitionCandidate;
    }
  | {
      readonly kind: "no-match";
      readonly legalCandidateCount: number;
    }
  | {
      readonly kind: "ambiguous";
      readonly candidates: readonly LegalTransitionCandidate[];
      readonly legalCandidateCount: number;
    };

function square(value: ChessJsSquare): Square {
  return value as Square;
}

function enPassantCapturedSquare(move: ChessJsMove): Square {
  return `${move.to[0]}${move.from[1]}` as Square;
}

function castleRookMove(move: ChessJsMove) {
  const rank = move.color === "w" ? "1" : "8";
  if (move.isKingsideCastle()) {
    return { from: `h${rank}` as Square, to: `f${rank}` as Square };
  }
  if (move.isQueensideCastle()) {
    return { from: `a${rank}` as Square, to: `d${rank}` as Square };
  }
  return null;
}

export function toCommittedChessMove(move: ChessJsMove): CommittedChessMove {
  const capturedSquare = move.captured === undefined
    ? null
    : move.isEnPassant()
      ? enPassantCapturedSquare(move)
      : square(move.to);
  const rookMove = castleRookMove(move);
  return {
    color: COLORS[move.color],
    from: square(move.from),
    to: square(move.to),
    piece: PIECE_TYPES[move.piece],
    ...(move.captured === undefined
      ? {}
      : { captured: PIECE_TYPES[move.captured] }),
    ...(capturedSquare === null ? {} : { capturedSquare }),
    ...(move.promotion === undefined
      ? {}
      : { promotion: PIECE_TYPES[move.promotion] }),
    ...(rookMove === null ? {} : { rookMove }),
    san: move.san,
    uci: `${move.from}${move.to}${move.promotion ?? ""}`,
    fenBefore: move.before,
    fenAfter: move.after,
    isCapture: move.isCapture() || move.isEnPassant(),
    isEnPassant: move.isEnPassant(),
    isPromotion: move.isPromotion(),
    isKingsideCastle: move.isKingsideCastle(),
    isQueensideCastle: move.isQueensideCastle(),
  };
}

export function selectMatchingCandidates(
  observed: BoardSnapshot,
  candidates: readonly LegalTransitionCandidate[],
): CandidateSelection {
  const matching = candidates
    .filter((candidate) => sameBoardPosition(candidate.board, observed))
    .sort((left, right) => left.move.uci.localeCompare(right.move.uci));
  if (matching.length === 0) return { kind: "no-match" };
  const candidate = matching[0];
  if (matching.length === 1 && candidate !== undefined) {
    return { kind: "unique-match", candidate };
  }
  return { kind: "ambiguous", candidates: matching };
}

export function findMatchingLegalTransition(
  chess: Chess,
  observed: BoardSnapshot,
): LegalTransitionMatch {
  if (sameBoardPosition(projectChessBoard(chess, observed.timestamp), observed)) {
    return { kind: "unchanged" };
  }

  const legalMoves = chess.moves({ verbose: true });
  const candidates = legalMoves.map((move): LegalTransitionCandidate => ({
    move: toCommittedChessMove(move),
    fenAfter: move.after,
    board: projectChessBoard(new Chess(move.after), observed.timestamp),
  }));
  const selected = selectMatchingCandidates(observed, candidates);
  if (selected.kind === "no-match") {
    return { kind: "no-match", legalCandidateCount: candidates.length };
  }
  if (selected.kind === "ambiguous") {
    return {
      kind: "ambiguous",
      candidates: selected.candidates,
      legalCandidateCount: candidates.length,
    };
  }
  return selected;
}
