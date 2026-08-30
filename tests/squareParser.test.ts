import assert from "node:assert/strict";
import test from "node:test";

import {
  parseSquareClass,
  parseSquareFromClassList,
} from "../src/chesscom/squareParser.js";

const confirmedSquares = [
  ["square-42", "d2"],
  ["square-44", "d4"],
  ["square-28", "b8"],
  ["square-36", "c6"],
  ["square-33", "c3"],
  ["square-45", "d5"],
  ["square-56", "e6"],
] as const;

for (const [className, square] of confirmedSquares) {
  test(`${className} converts to ${square}`, () => {
    assert.equal(parseSquareClass(className), square);
  });
}

test("invalid square classes are rejected", () => {
  for (const value of ["square-00", "square-19", "square-91", "square-a1", "square-421", "piece"]) {
    assert.equal(parseSquareClass(value), null);
  }
});

test("a class list must contain exactly one valid square", () => {
  assert.equal(parseSquareFromClassList(["piece", "wp", "square-42"]), "d2");
  assert.equal(parseSquareFromClassList(["piece", "wp"]), null);
  assert.equal(parseSquareFromClassList(["square-42", "square-44"]), null);
});
