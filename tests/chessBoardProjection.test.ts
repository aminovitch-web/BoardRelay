import assert from "node:assert/strict";
import test from "node:test";

import { Chess } from "../src/chess/chessJs.js";
import { projectChessBoard } from "../src/chess/chessBoardProjection.js";

test("projects the standard chess.js position into a canonical BoardSnapshot", () => {
  const snapshot = projectChessBoard(new Chess(), 42);

  assert.equal(snapshot.timestamp, 42);
  assert.equal(snapshot.pieces.length, 32);
  assert.deepEqual(snapshot.pieces.slice(0, 4), [
    { color: "white", type: "rook", square: "a1" },
    { color: "white", type: "pawn", square: "a2" },
    { color: "black", type: "pawn", square: "a7" },
    { color: "black", type: "rook", square: "a8" },
  ]);
  assert.deepEqual(snapshot.pieces.at(-1), {
    color: "black",
    type: "rook",
    square: "h8",
  });
});

test("projects a move and capture without retaining chess.js objects", () => {
  const chess = new Chess();
  chess.move("e4");
  chess.move("d5");
  chess.move("exd5");

  const snapshot = projectChessBoard(chess, 7);

  assert.equal(snapshot.pieces.length, 31);
  assert.deepEqual(
    snapshot.pieces.find((piece) => piece.square === "d5"),
    { color: "white", type: "pawn", square: "d5" },
  );
  assert.equal(snapshot.pieces.some((piece) => piece.square === "e2"), false);
  assert.equal(snapshot.pieces.some((piece) => piece.square === "d7"), false);
  assert.equal(Object.values(snapshot.pieces[0] ?? {}).some((value) => typeof value === "object"), false);
});

test("projects castling, en passant, and promotion result boards exactly", () => {
  const castle = new Chess("r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1");
  castle.move({ from: "e1", to: "g1" });
  const castleBoard = projectChessBoard(castle, 1);
  assert.deepEqual(
    castleBoard.pieces.filter((piece) => piece.color === "white"),
    [
      { color: "white", type: "rook", square: "a1" },
      { color: "white", type: "rook", square: "f1" },
      { color: "white", type: "king", square: "g1" },
    ],
  );

  const enPassant = new Chess("4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1");
  enPassant.move({ from: "e5", to: "d6" });
  const enPassantBoard = projectChessBoard(enPassant, 2);
  assert.deepEqual(
    enPassantBoard.pieces.find((piece) => piece.square === "d6"),
    { color: "white", type: "pawn", square: "d6" },
  );
  assert.equal(enPassantBoard.pieces.some((piece) => piece.square === "d5"), false);

  const promotion = new Chess("4k3/P7/8/8/8/8/8/4K3 w - - 0 1");
  promotion.move({ from: "a7", to: "a8", promotion: "n" });
  assert.deepEqual(
    projectChessBoard(promotion, 3).pieces.find((piece) => piece.square === "a8"),
    { color: "white", type: "knight", square: "a8" },
  );
});
