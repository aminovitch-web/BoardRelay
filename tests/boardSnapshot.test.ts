import assert from "node:assert/strict";
import test from "node:test";

import { createBoardSnapshot } from "../src/game/boardSnapshot.js";
import type { PieceState } from "../src/game/types.js";

test("a BoardSnapshot projects only chess data and cannot retain an HTMLElement reference", () => {
  const element = { nodeName: "DIV" };
  const contaminated = {
    color: "white",
    type: "pawn",
    square: "d2",
    element,
  } as PieceState & { readonly element: object };

  const snapshot = createBoardSnapshot([contaminated], 1);

  assert.deepEqual(snapshot.pieces, [{ color: "white", type: "pawn", square: "d2" }]);
  assert.equal("element" in (snapshot.pieces[0] ?? {}), false);
});

test("createBoardSnapshot rejects two occupants on the same square", () => {
  assert.throws(
    () => createBoardSnapshot([
      { color: "black", type: "pawn", square: "a1" },
      { color: "white", type: "pawn", square: "a1" },
    ], 1),
    /Duplicate square in BoardSnapshot: a1/,
  );
});
