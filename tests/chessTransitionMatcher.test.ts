import assert from "node:assert/strict";
import test from "node:test";

import { Chess } from "../src/chess/chessJs.js";
import { projectChessBoard } from "../src/chess/chessBoardProjection.js";
import {
  findMatchingLegalTransition,
  selectMatchingCandidates,
  type LegalTransitionCandidate,
} from "../src/chess/chessTransitionMatcher.js";
import { createBoardSnapshot } from "../src/game/boardSnapshot.js";

function boardAfter(
  fen: string,
  move: { readonly from: string; readonly to: string; readonly promotion?: string },
) {
  const chess = new Chess(fen);
  chess.move(move);
  return projectChessBoard(chess, 99);
}

test("returns unchanged before enumerating a false move", () => {
  const chess = new Chess();
  const originalFen = chess.fen();
  const result = findMatchingLegalTransition(chess, projectChessBoard(chess, 999));

  assert.deepEqual(result, { kind: "unchanged" });
  assert.equal(chess.fen(), originalFen);
  assert.deepEqual(chess.history(), []);
});

test("finds exactly one legal e2-e4 transition without mutating the source", () => {
  const chess = new Chess();
  const originalFen = chess.fen();
  const observed = boardAfter(originalFen, { from: "e2", to: "e4" });

  const result = findMatchingLegalTransition(chess, observed);

  assert.equal(result.kind, "unique-match");
  if (result.kind !== "unique-match") return;
  assert.deepEqual(result.candidate.move, {
    color: "white",
    from: "e2",
    to: "e4",
    piece: "pawn",
    san: "e4",
    uci: "e2e4",
    fenBefore: originalFen,
    fenAfter: result.candidate.fenAfter,
    isCapture: false,
    isEnPassant: false,
    isPromotion: false,
    isKingsideCastle: false,
    isQueensideCastle: false,
  });
  assert.equal(result.candidate.fenAfter, observed.pieces.length === 32
    ? "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1"
    : "unreachable");
  assert.equal(chess.fen(), originalFen);
  assert.deepEqual(chess.history(), []);
});

test("describes a legal capture with the captured type and square", () => {
  const chess = new Chess();
  chess.move("e4");
  chess.move("d5");
  const before = chess.fen();
  const observed = boardAfter(before, { from: "e4", to: "d5" });

  const result = findMatchingLegalTransition(chess, observed);

  assert.equal(result.kind, "unique-match");
  if (result.kind !== "unique-match") return;
  assert.equal(result.candidate.move.san, "exd5");
  assert.equal(result.candidate.move.uci, "e4d5");
  assert.equal(result.candidate.move.captured, "pawn");
  assert.equal(result.candidate.move.capturedSquare, "d5");
  assert.equal(result.candidate.move.isCapture, true);
  assert.equal(chess.fen(), before);
  assert.equal(chess.history().length, 2);
});

test("rejects an illegal teleport and a two-ply jump", () => {
  const chess = new Chess();
  const initial = projectChessBoard(chess, 0);
  const teleport = createBoardSnapshot(
    initial.pieces.map((piece) => piece.square === "e2"
      ? { ...piece, square: "e5" as const }
      : piece),
    1,
  );
  assert.equal(findMatchingLegalTransition(chess, teleport).kind, "no-match");

  const twoPly = new Chess();
  twoPly.move("e4");
  twoPly.move("e5");
  assert.equal(
    findMatchingLegalTransition(chess, projectChessBoard(twoPly, 2)).kind,
    "no-match",
  );
});

test("selects candidate cardinality explicitly for zero, one, and many", () => {
  const chess = new Chess();
  const observed = boardAfter(chess.fen(), { from: "e2", to: "e4" });
  const match = findMatchingLegalTransition(chess, observed);
  assert.equal(match.kind, "unique-match");
  if (match.kind !== "unique-match") return;
  const candidate: LegalTransitionCandidate = match.candidate;

  assert.deepEqual(selectMatchingCandidates(observed, []), { kind: "no-match" });
  assert.deepEqual(selectMatchingCandidates(observed, [candidate]), {
    kind: "unique-match",
    candidate,
  });
  assert.deepEqual(selectMatchingCandidates(observed, [candidate, candidate]), {
    kind: "ambiguous",
    candidates: [candidate, candidate],
  });
});
