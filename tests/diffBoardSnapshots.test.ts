import assert from "node:assert/strict";
import test from "node:test";

import { createBoardSnapshot } from "../src/game/boardSnapshot.js";
import { diffBoardSnapshots } from "../src/game/diffBoardSnapshots.js";
import type { BoardSnapshot, PieceState } from "../src/game/types.js";

const wp = (square: PieceState["square"]): PieceState => ({ color: "white", type: "pawn", square });
const bp = (square: PieceState["square"]): PieceState => ({ color: "black", type: "pawn", square });
const wn = (square: PieceState["square"]): PieceState => ({ color: "white", type: "knight", square });
const bn = (square: PieceState["square"]): PieceState => ({ color: "black", type: "knight", square });
const wr = (square: PieceState["square"]): PieceState => ({ color: "white", type: "rook", square });
const wk = (square: PieceState["square"]): PieceState => ({ color: "white", type: "king", square });
const wq = (square: PieceState["square"]): PieceState => ({ color: "white", type: "queen", square });

function standardCaptureSequence(): readonly PieceState[][] {
  const pieces: PieceState[] = [];
  const backRank = ["rook", "knight", "bishop", "queen", "king", "bishop", "knight", "rook"] as const;
  const files = ["a", "b", "c", "d", "e", "f", "g", "h"] as const;

  for (const [index, file] of files.entries()) {
    const type = backRank[index];
    if (type === undefined) throw new Error("invalid back rank fixture");
    pieces.push({ color: "white", type, square: `${file}1` });
    pieces.push({ color: "white", type: "pawn", square: `${file}2` });
    pieces.push({ color: "black", type: "pawn", square: `${file}7` });
    pieces.push({ color: "black", type, square: `${file}8` });
  }

  const relocate = (position: readonly PieceState[], from: PieceState["square"], to: PieceState["square"]): PieceState[] => (
    position.map((piece) => piece.square === from ? { ...piece, square: to } : piece)
  );
  const remove = (position: readonly PieceState[], square: PieceState["square"]): PieceState[] => (
    position.filter((piece) => piece.square !== square)
  );

  let position32 = relocate(pieces, "e2", "e4");
  position32 = relocate(position32, "c2", "c4");
  position32 = relocate(position32, "f2", "f4");
  position32 = relocate(position32, "d7", "d5");
  position32 = relocate(position32, "b7", "b5");
  position32 = relocate(position32, "e7", "e5");

  const position31 = relocate(remove(position32, "d5"), "e4", "d5");
  const position30 = relocate(remove(position31, "c4"), "b5", "c4");
  const position29 = relocate(remove(position30, "f4"), "e5", "f4");
  return [position32, position31, position30, position29];
}

function snapshot(pieces: readonly PieceState[], timestamp = 1): BoardSnapshot {
  return createBoardSnapshot(pieces, timestamp);
}

test("detects the confirmed local quiet move d2-d4", () => {
  assert.deepEqual(diffBoardSnapshots(snapshot([wp("d2")]), snapshot([wp("d4")], 2)), {
    kind: "move",
    color: "white",
    piece: "pawn",
    from: "d2",
    to: "d4",
  });
});

test("detects the confirmed opponent move b8-c6 without inventing a local/remote flag", () => {
  assert.deepEqual(diffBoardSnapshots(snapshot([bn("b8")]), snapshot([bn("c6")], 2)), {
    kind: "move",
    color: "black",
    piece: "knight",
    from: "b8",
    to: "c6",
  });
});

test("detects the confirmed normal capture e6xd5", () => {
  assert.deepEqual(
    diffBoardSnapshots(snapshot([wn("d5"), bp("e6")]), snapshot([bp("d5")], 2)),
    {
      kind: "capture",
      color: "black",
      piece: "pawn",
      from: "e6",
      to: "d5",
      captured: { color: "white", piece: "knight", square: "d5" },
    },
  );
});

test("classifies three successive normal captures from 32 to 29 pieces", () => {
  const positions = standardCaptureSequence();
  assert.deepEqual(positions.map((position) => position.length), [32, 31, 30, 29]);

  const transitions = positions.slice(1).map((position, index) => (
    diffBoardSnapshots(snapshot(positions[index] ?? []), snapshot(position, index + 2))
  ));

  assert.deepEqual(transitions, [
    {
      kind: "capture",
      color: "white",
      piece: "pawn",
      from: "e4",
      to: "d5",
      captured: { color: "black", piece: "pawn", square: "d5" },
    },
    {
      kind: "capture",
      color: "black",
      piece: "pawn",
      from: "b5",
      to: "c4",
      captured: { color: "white", piece: "pawn", square: "c4" },
    },
    {
      kind: "capture",
      color: "black",
      piece: "pawn",
      from: "e5",
      to: "f4",
      captured: { color: "white", piece: "pawn", square: "f4" },
    },
  ]);
});

test("classifies a simple move while preserving all 32 pieces", () => {
  const position32 = standardCaptureSequence()[0];
  if (position32 === undefined) throw new Error("missing 32-piece fixture");
  const moved32 = position32.map((piece) => (
    piece.color === "white" && piece.type === "knight" && piece.square === "g1"
      ? { ...piece, square: "f3" as const }
      : piece
  ));

  assert.equal(position32.length, 32);
  assert.equal(moved32.length, 32);
  assert.deepEqual(diffBoardSnapshots(snapshot(position32), snapshot(moved32, 2)), {
    kind: "move",
    color: "white",
    piece: "knight",
    from: "g1",
    to: "f3",
  });
});

test("timestamp-only changes produce no logical difference", () => {
  assert.deepEqual(diffBoardSnapshots(snapshot([wp("d2")], 1), snapshot([wp("d2")], 99)), { kind: "none" });
});

test("DOM ordering changes produce no logical difference", () => {
  const previous: BoardSnapshot = { pieces: [wp("d2"), bn("b8")], timestamp: 1 };
  const current: BoardSnapshot = { pieces: [bn("b8"), wp("d2")], timestamp: 2 };
  assert.deepEqual(diffBoardSnapshots(previous, current), { kind: "none" });
});

test("highlight and element-pool noise with the same logical pieces produces no event", () => {
  assert.deepEqual(diffBoardSnapshots(snapshot([wp("d2"), bn("b8")]), snapshot([wp("d2"), bn("b8")], 2)), {
    kind: "none",
  });
});

test("distinguishes identical pieces by their occupied squares", () => {
  assert.deepEqual(diffBoardSnapshots(snapshot([wr("a1"), wr("h1")]), snapshot([wr("a1"), wr("h2")], 2)), {
    kind: "move",
    color: "white",
    piece: "rook",
    from: "h1",
    to: "h2",
  });
});

test("resync diagnostics cannot leak an HTMLElement reference", () => {
  const contaminated = {
    color: "white",
    type: "pawn",
    square: "d2",
    element: { nodeName: "DIV" },
  } as PieceState & { readonly element: object };
  const previous: BoardSnapshot = { pieces: [contaminated], timestamp: 1 };
  const result = diffBoardSnapshots(previous, { pieces: [], timestamp: 2 });

  assert.equal(result.kind, "resync");
  if (result.kind === "resync") {
    assert.deepEqual(result.removed, [{ color: "white", type: "pawn", square: "d2" }]);
  }
});

test("a raw snapshot with duplicate occupants cannot be misclassified as a move", () => {
  const previous: BoardSnapshot = {
    pieces: [bp("a1"), wp("a1")],
    timestamp: 1,
  };
  const current: BoardSnapshot = { pieces: [wp("a2")], timestamp: 2 };

  assert.deepEqual(diffBoardSnapshots(previous, current), {
    kind: "resync",
    reason: "invalid-snapshot",
    removed: [],
    added: [],
  });
});

const unsupportedTransitions = [
  {
    name: "castling",
    previous: [wk("e1"), wr("h1")],
    current: [wk("g1"), wr("f1")],
  },
  {
    name: "promotion",
    previous: [wp("e7")],
    current: [wq("e8")],
  },
  {
    name: "en passant",
    previous: [wp("e5"), bp("d5")],
    current: [wp("d6")],
  },
  {
    name: "two simultaneous quiet moves",
    previous: [wp("d2"), bn("b8")],
    current: [wp("d4"), bn("c6")],
  },
  {
    name: "a disappearance without an attacker",
    previous: [wp("d2")],
    current: [],
  },
  {
    name: "an unexplained appearance",
    previous: [],
    current: [wp("d2")],
  },
  {
    name: "an apparent capture of an allied piece",
    previous: [wp("d5"), wn("e6")],
    current: [wp("e6")],
  },
] as const;

for (const transition of unsupportedTransitions) {
  test(`${transition.name} requests a resync instead of inventing a move`, () => {
    const result = diffBoardSnapshots(snapshot(transition.previous), snapshot(transition.current, 2));
    assert.equal(result.kind, "resync");
    if (result.kind === "resync") {
      assert.equal(result.reason, "ambiguous-transition");
      assert.ok(Array.isArray(result.removed));
      assert.ok(Array.isArray(result.added));
    }
  });
}
