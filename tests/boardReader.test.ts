import assert from "node:assert/strict";
import test from "node:test";

import {
  parsePieceClass,
  readBoardSnapshot,
} from "../src/chesscom/boardReader.js";
import { SELECTORS } from "../src/chesscom/selectors.js";
import { fakeElement, fakeRoot } from "./domFakes.js";

const pieceClasses = [
  ["wp", "white", "pawn"],
  ["wn", "white", "knight"],
  ["wb", "white", "bishop"],
  ["wr", "white", "rook"],
  ["wq", "white", "queen"],
  ["wk", "white", "king"],
  ["bp", "black", "pawn"],
  ["bn", "black", "knight"],
  ["bb", "black", "bishop"],
  ["br", "black", "rook"],
  ["bq", "black", "queen"],
  ["bk", "black", "king"],
] as const;

for (const [className, color, type] of pieceClasses) {
  test(`${className} parses as ${color} ${type}`, () => {
    assert.deepEqual(parsePieceClass(["piece", className, "square-11"]), { color, type });
  });
}

test("an unknown or ambiguous piece class is rejected", () => {
  assert.equal(parsePieceClass(["piece", "square-11"]), null);
  assert.equal(parsePieceClass(["piece", "wp", "bn", "square-11"]), null);
  assert.equal(parsePieceClass(["piece", "toString", "square-11"]), null);
});

test("a stable board becomes a sorted data-only snapshot", () => {
  const root = fakeRoot({
    queryAll: {
      [SELECTORS.PIECE]: [
        fakeElement({ classes: ["piece", "bk", "square-58"] }),
        fakeElement({ classes: ["piece", "wp", "square-42"] }),
      ],
    },
  });

  assert.deepEqual(readBoardSnapshot(root, 123), {
    kind: "success",
    snapshot: {
      pieces: [
        { color: "white", type: "pawn", square: "d2" },
        { color: "black", type: "king", square: "e8" },
      ],
      timestamp: 123,
    },
  });
});

for (const classes of [
  ["piece", "wp", "square-42", "dragging"],
  ["piece", "wp", "dragging"],
  ["piece", "wp", "dragging", "square-42"],
]) {
  test(`drag state '${classes.join(" ")}' rejects the whole snapshot`, () => {
    const result = readBoardSnapshot(fakeRoot({
      queryAll: { [SELECTORS.PIECE]: [fakeElement({ classes })] },
    }), 1);

    assert.equal(result.kind, "not-ready");
    if (result.kind === "not-ready") assert.equal(result.reason, "dragging");
  });
}

test("a piece without a square rejects the whole snapshot", () => {
  const result = readBoardSnapshot(fakeRoot({
    queryAll: { [SELECTORS.PIECE]: [fakeElement({ classes: ["piece", "wp"] })] },
  }), 1);

  assert.equal(result.kind, "not-ready");
  if (result.kind === "not-ready") assert.equal(result.reason, "missing-square");
});

test("an empty board is not adopted as a stable chess position", () => {
  const result = readBoardSnapshot(fakeRoot({ queryAll: { [SELECTORS.PIECE]: [] } }), 1);

  assert.equal(result.kind, "not-ready");
  if (result.kind === "not-ready") assert.equal(result.reason, "no-pieces");
});

test("an unrecognized piece token rejects the whole snapshot", () => {
  const result = readBoardSnapshot(fakeRoot({
    queryAll: { [SELECTORS.PIECE]: [fakeElement({ classes: ["piece", "wx", "square-42"] })] },
  }), 1);

  assert.equal(result.kind, "not-ready");
  if (result.kind === "not-ready") assert.equal(result.reason, "invalid-piece");
});

test("duplicate occupants reject the whole snapshot", () => {
  const result = readBoardSnapshot(fakeRoot({
    queryAll: {
      [SELECTORS.PIECE]: [
        fakeElement({ classes: ["piece", "wp", "square-42"] }),
        fakeElement({ classes: ["piece", "bn", "square-42"] }),
      ],
    },
  }), 1);

  assert.equal(result.kind, "not-ready");
  if (result.kind === "not-ready") assert.equal(result.reason, "duplicate-square");
});

test("a captured piece recycled from piece to element-pool is no longer selected", () => {
  let victimClasses = ["piece", "wn", "square-45"];
  let attackerClasses = ["piece", "bp", "square-56"];
  const mutableElement = (readClasses: () => readonly string[]): Element => ({
    get classList(): DOMTokenList {
      const classes = readClasses();
      return {
        contains: (token: string) => classes.includes(token),
        [Symbol.iterator]: () => classes[Symbol.iterator](),
      } as unknown as DOMTokenList;
    },
  } as Element);
  const victim = mutableElement(() => victimClasses);
  const attacker = mutableElement(() => attackerClasses);
  const allNodes = [victim, attacker];
  const board = {
    querySelectorAll(selector: string): NodeListOf<Element> {
      assert.equal(selector, SELECTORS.PIECE);
      return allNodes.filter((node) => node.classList.contains("piece")) as unknown as NodeListOf<Element>;
    },
  } as ParentNode;

  const before = readBoardSnapshot(board, 1);
  assert.equal(before.kind, "success");
  if (before.kind === "success") assert.equal(before.snapshot.pieces.length, 2);

  victimClasses = ["element-pool"];
  attackerClasses = ["piece", "bp", "square-45"];
  assert.deepEqual(readBoardSnapshot(board, 2), {
    kind: "success",
    snapshot: {
      pieces: [{ color: "black", type: "pawn", square: "d5" }],
      timestamp: 2,
    },
  });
});
