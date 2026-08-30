import assert from "node:assert/strict";
import test from "node:test";

import { ChessGameState } from "../src/chess/ChessGameState.js";
import { Chess } from "../src/chess/chessJs.js";
import type {
  ChessJsPieceSymbol,
  ChessJsSquare,
} from "../src/chess/chessJs.js";
import { projectChessBoard } from "../src/chess/chessBoardProjection.js";
import { findMatchingLegalTransition } from "../src/chess/chessTransitionMatcher.js";

interface MoveInput {
  readonly from: ChessJsSquare;
  readonly to: ChessJsSquare;
  readonly promotion?: ChessJsPieceSymbol;
}

function uniqueMatch(fen: string, move: MoveInput) {
  const source = new Chess(fen);
  const target = new Chess(fen);
  target.move(move);
  const result = findMatchingLegalTransition(source, projectChessBoard(target, 1));
  assert.equal(result.kind, "unique-match");
  if (result.kind !== "unique-match") throw new Error("expected unique match");
  assert.equal(source.fen(), fen);
  assert.deepEqual(source.history(), []);
  return result.candidate;
}

test("recognizes white and black castling on both sides as one legal move", () => {
  const cases = [
    {
      fen: "r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1",
      move: { from: "e1", to: "g1" },
      san: "O-O",
      uci: "e1g1",
      rookMove: { from: "h1", to: "f1" },
      kingside: true,
    },
    {
      fen: "r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1",
      move: { from: "e1", to: "c1" },
      san: "O-O-O",
      uci: "e1c1",
      rookMove: { from: "a1", to: "d1" },
      kingside: false,
    },
    {
      fen: "r3k2r/8/8/8/8/8/8/R3K2R b KQkq - 0 1",
      move: { from: "e8", to: "g8" },
      san: "O-O",
      uci: "e8g8",
      rookMove: { from: "h8", to: "f8" },
      kingside: true,
    },
    {
      fen: "r3k2r/8/8/8/8/8/8/R3K2R b KQkq - 0 1",
      move: { from: "e8", to: "c8" },
      san: "O-O-O",
      uci: "e8c8",
      rookMove: { from: "a8", to: "d8" },
      kingside: false,
    },
  ] as const;

  for (const entry of cases) {
    const candidate = uniqueMatch(entry.fen, entry.move);
    assert.equal(candidate.move.san, entry.san);
    assert.equal(candidate.move.uci, entry.uci);
    assert.deepEqual(candidate.move.rookMove, entry.rookMove);
    assert.equal(candidate.move.isKingsideCastle, entry.kingside);
    assert.equal(candidate.move.isQueensideCastle, !entry.kingside);
  }
});

test("recognizes white and black en passant with the off-target capture square", () => {
  const white = uniqueMatch(
    "4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1",
    { from: "e5", to: "d6" },
  );
  assert.equal(white.move.san, "exd6");
  assert.equal(white.move.isCapture, true);
  assert.equal(white.move.isEnPassant, true);
  assert.equal(white.move.captured, "pawn");
  assert.equal(white.move.capturedSquare, "d5");

  const black = uniqueMatch(
    "4k3/8/8/8/3Pp3/8/8/4K3 b - d3 0 1",
    { from: "e4", to: "d3" },
  );
  assert.equal(black.move.san, "exd3");
  assert.equal(black.move.isEnPassant, true);
  assert.equal(black.move.capturedSquare, "d4");
});

test("lets chess.js expire an unused en-passant right in the authoritative FEN", () => {
  const candidate = uniqueMatch(
    "4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1",
    { from: "e1", to: "f2" },
  );

  assert.equal(candidate.fenAfter.split(" ")[3], "-");
  assert.equal(candidate.move.isEnPassant, false);
});

test("preserves chess.js castling-right and FEN counter semantics", () => {
  const initialRights = "r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1";
  assert.equal(
    uniqueMatch(initialRights, { from: "e1", to: "f1" }).fenAfter.split(" ")[2],
    "kq",
  );
  assert.equal(
    uniqueMatch(initialRights, { from: "h1", to: "h2" }).fenAfter.split(" ")[2],
    "Qkq",
  );
  const rookCapture = uniqueMatch(
    "r3k2r/8/8/8/8/8/8/R3K2R b KQkq - 0 1",
    { from: "a8", to: "a1" },
  );
  const fields = rookCapture.fenAfter.split(" ");
  assert.equal(fields[2], "Kk");
  assert.equal(fields[4], "0");
  assert.equal(fields[5], "2");
});

test("distinguishes every white underpromotion and black promotion", () => {
  const expected = [
    ["q", "queen"],
    ["r", "rook"],
    ["b", "bishop"],
    ["n", "knight"],
  ] as const;

  for (const [symbol, type] of expected) {
    const candidate = uniqueMatch(
      "4k3/P7/8/8/8/8/8/4K3 w - - 0 1",
      { from: "a7", to: "a8", promotion: symbol },
    );
    assert.equal(candidate.move.promotion, type);
    assert.equal(candidate.move.uci, `a7a8${symbol}`);
    assert.equal(candidate.move.isPromotion, true);
  }

  const black = uniqueMatch(
    "7k/8/8/8/8/8/p7/7K b - - 0 1",
    { from: "a2", to: "a1", promotion: "q" },
  );
  assert.equal(black.move.color, "black");
  assert.equal(black.move.promotion, "queen");
  assert.equal(black.move.uci, "a2a1q");

  const blackUnderpromotion = uniqueMatch(
    "7k/8/8/8/8/8/p7/7K b - - 0 1",
    { from: "a2", to: "a1", promotion: "n" },
  );
  assert.equal(blackUnderpromotion.move.promotion, "knight");
  assert.equal(blackUnderpromotion.move.uci, "a2a1n");
});

test("recognizes a capture promotion without confusing the pawn and result type", () => {
  const candidate = uniqueMatch(
    "k6r/6P1/8/8/8/8/8/7K w - - 0 1",
    { from: "g7", to: "h8", promotion: "n" },
  );

  assert.equal(candidate.move.piece, "pawn");
  assert.equal(candidate.move.promotion, "knight");
  assert.equal(candidate.move.captured, "rook");
  assert.equal(candidate.move.capturedSquare, "h8");
  assert.equal(candidate.move.isCapture, true);
  assert.equal(candidate.move.san, "gxh8=N");
});

function trackingAfter(moves: readonly string[]) {
  const tracker = new ChessGameState();
  tracker.observe(projectChessBoard(new Chess(), 0));
  const observed = new Chess();
  for (const move of moves) {
    observed.move(move);
    const transition = tracker.observe(projectChessBoard(observed, observed.history().length));
    assert.equal(transition.kind, "move-committed");
  }
  const state = tracker.getState();
  assert.equal(state.status, "tracking");
  if (state.status !== "tracking") throw new Error("expected tracking state");
  return state;
}

test("exposes check and checkmate from the history-preserving engine", () => {
  const check = trackingAfter(["e4", "f6", "Qh5+"]);
  assert.equal(check.isCheck, true);
  assert.equal(check.isCheckmate, false);
  assert.equal(check.isGameOver, false);

  const mate = trackingAfter(["f3", "e5", "g4", "Qh4#"]);
  assert.equal(mate.isCheck, true);
  assert.equal(mate.isCheckmate, true);
  assert.equal(mate.isStalemate, false);
  assert.equal(mate.isGameOver, true);
});

test("exposes stalemate and draw from a fully validated legal history", () => {
  const state = trackingAfter([
    "e3", "a5", "Qh5", "Ra6", "Qxa5", "h5", "Qxc7", "Rah6", "h4",
    "f6", "Qxd7+", "Kf7", "Qxb7", "Qd3", "Qxb8", "Qh7", "Qxc8",
    "Kg6", "Qe6",
  ]);

  assert.equal(state.isCheck, false);
  assert.equal(state.isCheckmate, false);
  assert.equal(state.isStalemate, true);
  assert.equal(state.isGameOver, true);
  assert.equal(state.isDraw, true);
});

test("keeps halfmove, fullmove, and repetition state through committed history", () => {
  const quiet = trackingAfter(["Nf3", "Nf6"]);
  assert.equal(quiet.fen.split(" ")[4], "2");
  assert.equal(quiet.fen.split(" ")[5], "2");
  assert.equal(quiet.fullmoveNumber, 2);

  const pawnReset = trackingAfter(["Nf3", "Nf6", "e4"]);
  assert.equal(pawnReset.fen.split(" ")[4], "0");
  assert.equal(pawnReset.fullmoveNumber, 2);

  const repetition = trackingAfter([
    "Nf3", "Nf6", "Ng1", "Ng8", "Nf3", "Nf6", "Ng1", "Ng8",
  ]);
  assert.equal(repetition.isThreefoldRepetition, true);
  assert.equal(repetition.isDraw, true);
  assert.equal(repetition.isGameOver, true);
});
