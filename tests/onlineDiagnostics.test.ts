import assert from "node:assert/strict";
import test from "node:test";

import type { CapturedPiecesSnapshot } from "../src/chesscom/capturedPiecesReader.js";
import {
  compareCapturedPieces,
  countBoardPieces,
  formatDiffDiagnostics,
  formatMoveDiagnostics,
  formatSnapshotDiagnostics,
  formatStateMismatch,
} from "../src/chesscom/onlineDiagnostics.js";
import { createBoardSnapshot } from "../src/game/boardSnapshot.js";
import { diffBoardSnapshots } from "../src/game/diffBoardSnapshots.js";
import type { BoardSnapshot, PieceState } from "../src/game/types.js";

function observedPosition29(timestamp = 29): BoardSnapshot {
  const pieces: PieceState[] = [
    { color: "white", type: "king", square: "e1" },
    { color: "white", type: "queen", square: "d1" },
    { color: "white", type: "rook", square: "a1" },
    { color: "white", type: "rook", square: "h1" },
    { color: "white", type: "bishop", square: "c1" },
    { color: "white", type: "bishop", square: "f1" },
    { color: "white", type: "knight", square: "f3" },
    { color: "white", type: "pawn", square: "a2" },
    { color: "white", type: "pawn", square: "b2" },
    { color: "white", type: "pawn", square: "c2" },
    { color: "white", type: "pawn", square: "d4" },
    { color: "white", type: "pawn", square: "e4" },
    { color: "white", type: "pawn", square: "f2" },
    { color: "white", type: "pawn", square: "h3" },
    { color: "black", type: "king", square: "e8" },
    { color: "black", type: "queen", square: "c7" },
    { color: "black", type: "rook", square: "a8" },
    { color: "black", type: "rook", square: "h8" },
    { color: "black", type: "bishop", square: "c8" },
    { color: "black", type: "bishop", square: "f8" },
    { color: "black", type: "knight", square: "c6" },
    { color: "black", type: "knight", square: "h6" },
    { color: "black", type: "pawn", square: "a6" },
    { color: "black", type: "pawn", square: "b7" },
    { color: "black", type: "pawn", square: "d6" },
    { color: "black", type: "pawn", square: "e6" },
    { color: "black", type: "pawn", square: "f7" },
    { color: "black", type: "pawn", square: "g7" },
    { color: "black", type: "pawn", square: "h7" },
  ];
  return createBoardSnapshot(pieces, timestamp);
}

function capturedDom(
  includeBlackPawn = true,
): CapturedPiecesSnapshot {
  return {
    groups: [
      {
        pieces: [
          { color: "white", piece: "pawn", count: 1 },
          { color: "white", piece: "knight", count: 1 },
        ],
        score: 3,
      },
      {
        pieces: includeBlackPawn
          ? [{ color: "black", piece: "pawn", count: 1 }]
          : [],
        score: null,
      },
    ],
    timestamp: 29,
  };
}

test("formats the complete observed 29-piece snapshot deterministically", () => {
  const snapshot = observedPosition29();

  assert.deepEqual(countBoardPieces(snapshot), { white: 14, black: 15, total: 29 });
  assert.equal(formatSnapshotDiagnostics(snapshot), [
    "Snapshot synchronized",
    "total: 29",
    "white: 14",
    "black: 15",
    "white pieces:",
    "K: e1",
    "Q: d1",
    "R: a1,h1",
    "B: c1,f1",
    "N: f3",
    "P: a2,b2,c2,d4,e4,f2,h3",
    "black pieces:",
    "K: e8",
    "Q: c7",
    "R: a8,h8",
    "B: c8,f8",
    "N: c6,h6",
    "P: a6,b7,d6,e6,f7,g7,h7",
  ].join("\n"));
});

test("formats a capture diff and its normalized event with current counts", () => {
  const currentBase = observedPosition29();
  const current = createBoardSnapshot(currentBase.pieces.map((piece) => (
    piece.color === "black" && piece.type === "pawn" && piece.square === "e6"
      ? { ...piece, square: "d5" }
      : piece
  )), 30);
  const previous = createBoardSnapshot([
    ...currentBase.pieces,
    { color: "white", type: "knight", square: "d5" },
  ], 29);
  const diff = diffBoardSnapshots(previous, current);
  assert.equal(diff.kind, "capture");
  if (diff.kind !== "capture") throw new Error("expected capture fixture");

  assert.equal(formatDiffDiagnostics(previous, current, diff), [
    "Board diff",
    "Previous: white=15 black=15 total=30",
    "Current: white=14 black=15 total=29",
    "Removed: white knight d5",
    "Moved: black pawn e6 -> d5",
    "Added: none",
    "Classification: capture",
  ].join("\n"));
  assert.equal(
    formatMoveDiagnostics(diff, current),
    "Capture detected: e6xd5; captured: white knight; pieces: white=14 black=15 total=29",
  );
});

test("formats an ambiguous resync without inventing a moved piece", () => {
  const previous = createBoardSnapshot([
    { color: "white", type: "king", square: "e1" },
    { color: "white", type: "rook", square: "h1" },
  ], 1);
  const current = createBoardSnapshot([
    { color: "white", type: "rook", square: "f1" },
    { color: "white", type: "king", square: "g1" },
  ], 2);
  const diff = diffBoardSnapshots(previous, current);
  assert.equal(diff.kind, "resync");
  if (diff.kind !== "resync") throw new Error("expected resync fixture");

  const diagnostic = formatDiffDiagnostics(previous, current, diff);
  assert.match(diagnostic, /Removed: white king e1, white rook h1/);
  assert.match(diagnostic, /Moved: unavailable/);
  assert.match(diagnostic, /Added: white rook f1, white king g1/);
  assert.match(diagnostic, /Classification: resync \(ambiguous-transition\)/);
});

test("matches board inventory against aggregated captured-pieces groups", () => {
  const result = compareCapturedPieces(observedPosition29(), capturedDom());

  assert.equal(result.kind, "match");
  if (result.kind !== "match") throw new Error("expected matching cross-check");
  assert.deepEqual(result.boardMissing, [
    { color: "white", piece: "pawn", count: 1 },
    { color: "white", piece: "knight", count: 1 },
    { color: "black", piece: "pawn", count: 1 },
  ]);
  assert.deepEqual(result.capturedDom, result.boardMissing);
  assert.deepEqual(result.scores, [3]);
});

test("formats a secondary state mismatch without replacing the board snapshot", () => {
  const result = compareCapturedPieces(observedPosition29(), capturedDom(false));
  assert.equal(result.kind, "mismatch");
  if (result.kind !== "mismatch") throw new Error("expected mismatching cross-check");

  assert.equal(formatStateMismatch(result), [
    "State mismatch",
    "board snapshot: white=14 black=15 total=29",
    "missing from board: white pawn=1, white knight=1, black pawn=1",
    "captured-pieces DOM: white pawn=1, white knight=1",
    "scores: +3",
    "reason: captured-pieces and board snapshot disagree at snapshot time (secondary signal; DOM may lag)",
  ].join("\n"));
});

test("marks the captured-pieces cross-check unavailable when absent or non-standard", () => {
  assert.deepEqual(compareCapturedPieces(observedPosition29(), {
    groups: [],
    timestamp: 29,
  }), {
    kind: "unavailable",
    reason: "captured-pieces-not-found",
  });

  assert.deepEqual(compareCapturedPieces(observedPosition29(), {
    groups: [{ pieces: [], score: null }],
    timestamp: 29,
  }), {
    kind: "unavailable",
    reason: "captured-pieces-incomplete",
  });

  const promoted = createBoardSnapshot([
    ...observedPosition29().pieces,
    { color: "white", type: "queen", square: "g3" },
  ], 30);
  assert.deepEqual(compareCapturedPieces(promoted, capturedDom()), {
    kind: "unavailable",
    reason: "non-standard-inventory",
  });
});

test("marks captured-pieces inventory excess from a promotion as non-standard", () => {
  const kingsOnly = createBoardSnapshot([
    { color: "white", type: "king", square: "e1" },
    { color: "black", type: "king", square: "e8" },
  ], 31);

  assert.deepEqual(compareCapturedPieces(kingsOnly, {
    groups: [
      {
        pieces: [{ color: "white", piece: "queen", count: 2 }],
        score: null,
      },
      { pieces: [], score: null },
    ],
    timestamp: 31,
  }), {
    kind: "unavailable",
    reason: "non-standard-inventory",
  });
});

test("detects a promoted replacement from combined board and captured inventory", () => {
  const promotedRookAfterOriginalCapture = createBoardSnapshot([
    { color: "white", type: "king", square: "e1" },
    { color: "black", type: "king", square: "e8" },
    { color: "white", type: "rook", square: "a1" },
    { color: "white", type: "rook", square: "h1" },
    { color: "white", type: "pawn", square: "a2" },
    { color: "white", type: "pawn", square: "b2" },
    { color: "white", type: "pawn", square: "c2" },
    { color: "white", type: "pawn", square: "d2" },
    { color: "white", type: "pawn", square: "e2" },
    { color: "white", type: "pawn", square: "f2" },
    { color: "white", type: "pawn", square: "g2" },
  ], 32);

  assert.deepEqual(compareCapturedPieces(promotedRookAfterOriginalCapture, {
    groups: [
      { pieces: [{ color: "white", piece: "rook", count: 1 }], score: null },
      { pieces: [], score: null },
    ],
    timestamp: 32,
  }), {
    kind: "unavailable",
    reason: "non-standard-inventory",
  });
});

test("formats a quiet move with unchanged piece counts", () => {
  const event = {
    kind: "move",
    color: "white",
    piece: "pawn",
    from: "e2",
    to: "e4",
  } as const;
  const current = observedPosition29();
  assert.equal(
    formatMoveDiagnostics(event, current),
    "Move detected: e2 -> e4; pieces: white=14 black=15 total=29",
  );
});
