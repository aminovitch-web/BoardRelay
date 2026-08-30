import assert from "node:assert/strict";
import test from "node:test";

import { Chess } from "../src/chess/chessJs.js";
import { projectChessBoard } from "../src/chess/chessBoardProjection.js";
import { reconstructChessHistory } from "../src/chess/ChessHistoryReconstructor.js";
import {
  formatChessHistoryReconstructionDiagnostics,
  formatMoveHistoryDomBlockerDiagnostic,
  formatMoveHistorySnapshotDiagnostics,
} from "../src/chess/chessReconstructionDiagnostics.js";
import type {
  MoveHistoryReadySnapshot,
  MoveHistorySnapshot,
} from "../src/chess/moveHistoryTypes.js";

const unavailable: MoveHistorySnapshot = {
  status: "history-unavailable",
  gameId: "173460826098",
  sessionEpoch: 2,
  revision: 0,
  timestamp: 100,
  source: "unavailable",
  observedBoardRevision: 1,
  completeFromStart: false,
  reason: "trusted-move-history-dom-unconfirmed",
  plies: [],
};

const ready: MoveHistoryReadySnapshot = {
  status: "history-ready",
  gameId: "173460826098",
  sessionEpoch: 2,
  revision: 5,
  timestamp: 200,
  source: "synthetic-test",
  observedBoardRevision: 9,
  completeFromStart: true,
  reason: null,
  plies: [
    { plyIndex: 1, moveNumber: 1, color: "white", notation: "e4" },
    { plyIndex: 2, moveNumber: 1, color: "black", notation: "e5" },
  ],
};

test("formats an unavailable move-history snapshot without DOM content", () => {
  assert.equal(formatMoveHistorySnapshotDiagnostics(unavailable), [
    "Move history snapshot",
    "status: history-unavailable",
    "plies: 0",
    "completeFromStart: false",
    "source: unavailable",
    "gameId: 173460826098",
    "sessionEpoch: 2",
    "revision: 0",
    "observedBoardRevision: 1",
    "reason: trusted-move-history-dom-unconfirmed",
  ].join("\n"));
});

test("formats the hard stop and points only to targeted manual reconnaissance", () => {
  assert.equal(formatMoveHistoryDomBlockerDiagnostic(), [
    "Move history DOM unavailable",
    "reason: trusted-move-history-dom-unconfirmed",
    "runtimeReconstruction: disabled",
    "nextAction: collect targeted outerHTML via research/online/move-history-reconnaissance.md",
  ].join("\n"));
});

test("labels a pure successful replay as a non-adopted candidate", () => {
  const chess = new Chess();
  chess.move("e4", { strict: true });
  chess.move("e5", { strict: true });
  const result = reconstructChessHistory({
    history: ready,
    observedBoard: projectChessBoard(chess, 200),
    expectedGameId: "173460826098",
    expectedSessionEpoch: 2,
    boardRevision: 9,
  });

  assert.equal(formatChessHistoryReconstructionDiagnostics(result), [
    "Chess reconstruction candidate ready",
    "gameId: 173460826098",
    "sessionEpoch: 2",
    "historyRevision: 5",
    "boardRevision: 9",
    "historyLength: 2",
    `fen: ${chess.fen()}`,
    "turn: white",
    "adopted: false",
  ].join("\n"));
});

test("formats deferred and rejected reasons without claiming success", () => {
  const deferred = reconstructChessHistory({
    history: unavailable,
    observedBoard: projectChessBoard(new Chess(), 100),
    expectedGameId: "173460826098",
    expectedSessionEpoch: 2,
    boardRevision: 1,
  });
  const rejected = reconstructChessHistory({
    history: {
      ...ready,
      plies: [{
        plyIndex: 1,
        moveNumber: 1,
        color: "white",
        notation: "e5",
      }],
    },
    observedBoard: projectChessBoard(new Chess(), 100),
    expectedGameId: "173460826098",
    expectedSessionEpoch: 2,
    boardRevision: 9,
  });

  assert.equal(formatChessHistoryReconstructionDiagnostics(deferred), [
    "Chess reconstruction deferred",
    "reason: history-unavailable",
  ].join("\n"));
  assert.equal(formatChessHistoryReconstructionDiagnostics(rejected), [
    "Chess reconstruction rejected",
    "reason: illegal-history-move",
    "failingPlyIndex: 1",
  ].join("\n"));
});
