import assert from "node:assert/strict";
import test from "node:test";

import {
  parseCapturedPieceClass,
  parseCapturedScore,
  readCapturedPieces,
} from "../src/chesscom/capturedPiecesReader.js";
import { SELECTORS } from "../src/chesscom/selectors.js";
import { fakeElement, fakeRoot } from "./domFakes.js";

const capturedCases = [
  ["captured-pieces-b-2-pawns", { color: "black", piece: "pawn", count: 2 }],
  ["b-2-pawns", { color: "black", piece: "pawn", count: 2 }],
  ["captured-pieces-b-pawn", { color: "black", piece: "pawn", count: 1 }],
  ["captured-pieces-w-bishop", { color: "white", piece: "bishop", count: 1 }],
  ["captured-pieces-w-knight", { color: "white", piece: "knight", count: 1 }],
  ["captured-pieces-b-12-rooks", { color: "black", piece: "rook", count: 12 }],
] as const;

for (const [className, expected] of capturedCases) {
  test(`parses captured descriptor ${className}`, () => {
    assert.deepEqual(parseCapturedPieceClass(className), expected);
  });
}

test("rejects malformed or unsupported captured descriptors", () => {
  for (const value of [
    "captured-pieces-score",
    "captured-pieces-x-pawn",
    "captured-pieces-b-two-pawns",
    "captured-pieces-b-0-pawns",
    "captured-pieces-w-king",
    "highlight square-33",
  ]) {
    assert.equal(parseCapturedPieceClass(value), null);
  }
});

test("parses the observed material score +4", () => {
  assert.equal(parseCapturedScore(" +4 "), 4);
  assert.equal(parseCapturedScore("-2"), -2);
  assert.equal(parseCapturedScore(""), null);
  assert.equal(parseCapturedScore("+4 pawns"), null);
});

test("reads anonymous captured-pieces groups without guessing player-color semantics", () => {
  const blackPawns = fakeElement({ classes: ["captured-pieces-cpiece", "captured-pieces-b-2-pawns"] });
  const whiteBishop = fakeElement({ classes: ["captured-pieces-cpiece", "captured-pieces-w-bishop"] });
  const whiteKnight = fakeElement({ classes: ["captured-pieces-cpiece", "captured-pieces-w-knight"] });
  const score = fakeElement({ classes: ["captured-pieces-score"], textContent: "+4" });
  const whiteGroup = fakeElement({
    attributes: { "player-color": "2" },
    queryAll: { [SELECTORS.CAPTURED_ENTRY]: [blackPawns] },
    query: { [SELECTORS.CAPTURED_SCORE]: null },
  });
  const blackGroup = fakeElement({
    attributes: { "player-color": "1" },
    queryAll: { [SELECTORS.CAPTURED_ENTRY]: [whiteBishop, whiteKnight, score] },
    query: { [SELECTORS.CAPTURED_SCORE]: score },
  });
  const root = fakeRoot({ queryAll: { [SELECTORS.CAPTURED]: [whiteGroup, blackGroup] } });

  assert.deepEqual(readCapturedPieces(root, 321), {
    groups: [
      { pieces: [{ color: "black", piece: "pawn", count: 2 }], score: null },
      {
        pieces: [
          { color: "white", piece: "bishop", count: 1 },
          { color: "white", piece: "knight", count: 1 },
        ],
        score: 4,
      },
    ],
    timestamp: 321,
  });
});
