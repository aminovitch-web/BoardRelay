import assert from "node:assert/strict";
import test from "node:test";

import { readMoveHistory } from "../src/chesscom/moveHistoryReader.js";
import {
  discontinuousDataNodeRoot,
  discontinuousMoveNumberRoot,
  malformedContentMoveHistoryRoot,
  missingFirstPlyRoot,
  REAL_MOVE_HISTORY_SAN,
  realMoveHistoryRoot,
  whiteOnlyMoveHistoryRoot,
} from "./moveHistoryFixture.js";
import { fakeRoot } from "./domFakes.js";

test("reads the proven Chess.com move list fixture as an exact ready history", () => {
  const snapshot = readMoveHistory(realMoveHistoryRoot(), 77);

  assert.equal(snapshot.status, "history-ready");
  assert.equal(snapshot.completeFromStart, true);
  assert.equal(snapshot.reason, null);
  assert.equal(snapshot.timestamp, 77);
  assert.equal(snapshot.source, "chesscom-dom-move-list");
  assert.equal(snapshot.plies.length, 8);
  assert.deepEqual(snapshot.plies.map((ply) => ply.moveNumber), [1, 1, 2, 2, 3, 3, 4, 4]);
  assert.deepEqual(snapshot.plies.map((ply) => ply.color), [
    "white", "black", "white", "black", "white", "black", "white", "black",
  ]);
  assert.deepEqual(snapshot.plies.map((ply) => ply.plyIndex), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.deepEqual(snapshot.plies.map((ply) => ply.notation), [...REAL_MOVE_HISTORY_SAN]);
});

test("reconstructs SAN with figurines instead of dropping the piece letter", () => {
  const snapshot = readMoveHistory(realMoveHistoryRoot(), 78);

  assert.equal(snapshot.status, "history-ready");
  assert.equal(snapshot.plies[6]?.notation, "Nc3");
  assert.notEqual(snapshot.plies[6]?.notation, "c3");
});

test("accepts a row exposing only the white ply as a complete main line prefix", () => {
  const snapshot = readMoveHistory(whiteOnlyMoveHistoryRoot(), 79);

  assert.equal(snapshot.status, "history-ready");
  assert.equal(snapshot.completeFromStart, true);
  assert.deepEqual(snapshot.plies.map((ply) => ply.notation), ["d4"]);
});

test("marks an absent move-list container as hydrating", () => {
  const snapshot = readMoveHistory(fakeRoot({ query: {}, queryAll: {} }), 80);

  assert.equal(snapshot.status, "history-hydrating");
  assert.equal(snapshot.completeFromStart, false);
  assert.equal(snapshot.reason, "history-hydrating");
});

test("marks a discontinuous main-line ply sequence as malformed", () => {
  const snapshot = readMoveHistory(discontinuousDataNodeRoot(), 81);

  assert.equal(snapshot.status, "history-malformed");
  assert.equal(snapshot.completeFromStart, false);
  assert.equal(snapshot.reason, "history-gap");
});

test("marks a discontinuous move number sequence as malformed", () => {
  const snapshot = readMoveHistory(discontinuousMoveNumberRoot(), 82);

  assert.equal(snapshot.status, "history-malformed");
  assert.equal(snapshot.completeFromStart, false);
  assert.equal(snapshot.reason, "history-gap");
});

test("marks a missing first ply as a partial history instead of inventing the start", () => {
  const snapshot = readMoveHistory(missingFirstPlyRoot(), 83);

  assert.equal(snapshot.status, "history-partial");
  assert.equal(snapshot.completeFromStart, false);
  assert.equal(snapshot.reason, "history-start-missing");
});

test("rejects unsupported nested DOM inside SAN content", () => {
  const snapshot = readMoveHistory(malformedContentMoveHistoryRoot(), 84);

  assert.equal(snapshot.status, "history-malformed");
  assert.equal(snapshot.completeFromStart, false);
  assert.equal(snapshot.reason, "history-malformed");
});
