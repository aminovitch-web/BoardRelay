import assert from "node:assert/strict";
import test from "node:test";

import { Chess } from "../src/chess/chessJs.js";
import { projectChessBoard } from "../src/chess/chessBoardProjection.js";
import {
  ChessGameState,
  readChessRuleStatus,
} from "../src/chess/ChessGameState.js";
import { reconstructChessHistory } from "../src/chess/ChessHistoryReconstructor.js";
import { createBoardSnapshot } from "../src/game/boardSnapshot.js";
import type { BoardSnapshot, Square } from "../src/game/types.js";

function snapshotAfter(moves: readonly string[], timestamp = moves.length): BoardSnapshot {
  const chess = new Chess();
  for (const move of moves) chess.move(move);
  return projectChessBoard(chess, timestamp);
}

function impossibleInitialSnapshot(): BoardSnapshot {
  const initial = snapshotAfter([]);
  return createBoardSnapshot(
    initial.pieces.map((piece) => piece.square === "e2"
      ? { ...piece, square: "e5" as Square }
      : piece),
    10,
  );
}

function readyHistory(
  moves: readonly string[],
  timestamp = moves.length,
) {
  return {
    status: "history-ready" as const,
    completeFromStart: true as const,
    reason: null,
    source: "synthetic-test",
    timestamp,
    gameId: "173460826098",
    sessionEpoch: 1,
    revision: 1,
    observedBoardRevision: 1,
    plies: moves.map((notation, index) => ({
      plyIndex: index + 1,
      moveNumber: Math.floor(index / 2) + 1,
      color: index % 2 === 0 ? "white" as const : "black" as const,
      notation,
    })),
  };
}

test("initializes tracking only from the exact standard initial board", () => {
  const tracker = new ChessGameState();

  assert.deepEqual(tracker.getState(), { status: "idle", fen: null });
  const transition = tracker.observe(snapshotAfter([]));
  const state = tracker.getState();

  assert.equal(transition.kind, "initialized");
  assert.equal(state.status, "tracking");
  if (state.status !== "tracking") return;
  assert.equal(state.fen, new Chess().fen());
  assert.equal(state.turn, "white");
  assert.equal(state.historyLength, 0);
  assert.equal(state.moveCount, 0);
  assert.equal(state.lastMove, null);
  assert.deepEqual(state.history, []);
  assert.equal(state.isCheck, false);
  assert.equal(state.isCheckmate, false);
  assert.equal(state.isStalemate, false);
  assert.equal(state.isGameOver, false);
});

test("commits one normal move and exposes authoritative rules state", () => {
  const tracker = new ChessGameState();
  tracker.observe(snapshotAfter([]));

  const transition = tracker.observe(snapshotAfter(["e4"]));
  const state = tracker.getState();

  assert.equal(transition.kind, "move-committed");
  if (transition.kind !== "move-committed") return;
  assert.equal(transition.candidateCount, 1);
  assert.equal(transition.move.san, "e4");
  assert.equal(transition.move.uci, "e2e4");
  assert.equal(state.status, "tracking");
  if (state.status !== "tracking") return;
  assert.equal(state.turn, "black");
  assert.equal(state.historyLength, 1);
  assert.equal(state.lastMove?.uci, "e2e4");
  assert.deepEqual(state.history.map((move) => move.san), ["e4"]);
  assert.equal(state.fen, new Chess().move("e4").after);
});

test("tracks a legal sequence and capture in order", () => {
  const tracker = new ChessGameState();
  tracker.observe(snapshotAfter([]));

  for (const moves of [
    ["e4"],
    ["e4", "e5"],
    ["e4", "e5", "Nf3"],
    ["e4", "e5", "Nf3", "d5"],
    ["e4", "e5", "Nf3", "d5", "exd5"],
  ]) {
    assert.equal(tracker.observe(snapshotAfter(moves)).kind, "move-committed");
  }

  const state = tracker.getState();
  assert.equal(state.status, "tracking");
  if (state.status !== "tracking") return;
  assert.equal(state.historyLength, 5);
  assert.deepEqual(state.history.map((move) => move.uci), [
    "e2e4",
    "e7e5",
    "g1f3",
    "d7d5",
    "e4d5",
  ]);
  assert.equal(state.lastMove?.captured, "pawn");
  assert.equal(state.lastMove?.capturedSquare, "d5");
  assert.equal(state.lastMove?.isCapture, true);
});

test("an identical snapshot never creates a duplicate move", () => {
  const tracker = new ChessGameState();
  tracker.observe(snapshotAfter([]));
  tracker.observe(snapshotAfter(["e4"]));

  const transition = tracker.observe(snapshotAfter(["e4"], 500));
  const state = tracker.getState();

  assert.equal(transition.kind, "unchanged");
  assert.equal(state.status, "tracking");
  if (state.status === "tracking") assert.equal(state.historyLength, 1);
});

test("an impossible snapshot desynchronizes without corrupting trusted state", () => {
  const tracker = new ChessGameState();
  tracker.observe(snapshotAfter([]));
  const trustedFen = new Chess().fen();

  const transition = tracker.observe(impossibleInitialSnapshot());
  const state = tracker.getState();

  assert.equal(transition.kind, "desynchronized");
  assert.equal(transition.reason, "no-legal-transition-matches-observed-board");
  assert.equal(state.status, "desynced");
  if (state.status !== "desynced") return;
  assert.equal(state.fen, null);
  assert.equal(state.lastTrustedFen, trustedFen);
  assert.equal(state.historyLength, 0);
});

test("recovers only when the exact last trusted board returns", () => {
  const tracker = new ChessGameState();
  tracker.observe(snapshotAfter([]));
  tracker.observe(impossibleInitialSnapshot());

  assert.equal(tracker.observe(snapshotAfter(["e4"])).kind, "desynchronized");
  const recovered = tracker.observe(snapshotAfter([]));
  const state = tracker.getState();

  assert.equal(recovered.kind, "recovered");
  assert.equal(recovered.reason, "observed-board-matches-last-trusted-state");
  assert.equal(state.status, "tracking");
  if (state.status === "tracking") assert.equal(state.historyLength, 0);
});

test("a first non-initial board requires reconstruction and exposes no FEN", () => {
  const tracker = new ChessGameState();

  const transition = tracker.observe(snapshotAfter(["e4"]));
  const state = tracker.getState();

  assert.equal(transition.kind, "reconstruction-required");
  assert.equal(transition.reason, "non-initial-board-without-history");
  assert.equal(state.status, "reconstruction-required");
  if (state.status !== "reconstruction-required") return;
  assert.equal(state.fen, null);
  assert.equal(state.lastTrustedFen, null);
});

test("an initial hydration full resync becomes reconstruction-required", () => {
  const tracker = new ChessGameState();
  tracker.observe(snapshotAfter([]));

  const transition = tracker.observe(snapshotAfter(["e4", "e5"]), {
    domTransition: "full-resync",
  });

  assert.equal(transition.kind, "reconstruction-required");
  assert.equal(transition.reason, "initialization-discontinuity");
  assert.equal(tracker.getState().status, "reconstruction-required");
});

test("atomically adopts a trusted reconstruction candidate and resumes live tracking", () => {
  const tracker = new ChessGameState();
  const moves = ["d4", "d5", "e4", "dxe4", "b4", "e5", "Nc3", "exd4"] as const;
  const observedBoard = snapshotAfter(moves, 50);
  tracker.observe(observedBoard);

  const reconstruction = reconstructChessHistory({
    history: readyHistory(moves, 50),
    observedBoard,
    expectedGameId: "173460826098",
    expectedSessionEpoch: 1,
    boardRevision: 1,
  });

  assert.equal(reconstruction.kind, "candidate-ready");
  if (reconstruction.kind !== "candidate-ready") return;
  const adopted = tracker.adoptReconstruction(reconstruction.candidate, observedBoard);
  const state = tracker.getState();

  assert.equal(adopted.kind, "reconstructed");
  assert.equal(state.status, "tracking");
  if (state.status !== "tracking") return;
  assert.equal(state.historyLength, 8);
  assert.equal(state.lastMove?.san, "exd4");
  assert.equal(state.turn, "white");
  assert.equal(tracker.observe(snapshotAfter([...moves, "Qxd4"], 60)).kind, "move-committed");
});

test("the hydration exception never hides a missed transition after history exists", () => {
  const tracker = new ChessGameState();
  tracker.observe(snapshotAfter([]));
  tracker.observe(snapshotAfter(["e4"]));

  const transition = tracker.observe(snapshotAfter(["e4", "e5", "Nf3"]), {
    domTransition: "full-resync",
  });

  assert.equal(transition.kind, "desynchronized");
  assert.equal(tracker.getState().status, "desynced");
});

test("reset clears the previous game engine and history", () => {
  const tracker = new ChessGameState();
  tracker.observe(snapshotAfter([]));
  tracker.observe(snapshotAfter(["e4"]));

  tracker.reset();
  assert.deepEqual(tracker.getState(), { status: "idle", fen: null });
  tracker.observe(snapshotAfter([]));
  const state = tracker.getState();
  assert.equal(state.status, "tracking");
  if (state.status === "tracking") assert.deepEqual(state.history, []);
});

test("a first concrete game binding preserves only a compatible rules state", () => {
  const tracking = new ChessGameState();
  tracking.observe(snapshotAfter([]));
  tracking.observe(snapshotAfter(["e4"]));

  const rebound = tracking.observe(snapshotAfter([]), {
    sessionTransition: "first-concrete-game-id",
  });
  const reboundState = tracking.getState();
  assert.equal(rebound.kind, "initialized");
  assert.equal(reboundState.status, "tracking");
  if (reboundState.status === "tracking") assert.equal(reboundState.historyLength, 0);

  const reconstruction = new ChessGameState();
  reconstruction.observe(snapshotAfter(["e4"]));
  const initialized = reconstruction.observe(snapshotAfter([]), {
    sessionTransition: "first-concrete-game-id",
  });
  assert.equal(initialized.kind, "initialized");
  assert.equal(reconstruction.getState().status, "tracking");
});

test("reads insufficient-material and fifty-move draws from current chess.js APIs", () => {
  const insufficient = readChessRuleStatus(
    new Chess("8/8/8/8/8/8/8/K6k w - - 0 1"),
  );
  assert.equal(insufficient.isInsufficientMaterial, true);
  assert.equal(insufficient.isDrawByFiftyMoves, false);
  assert.equal(insufficient.isDraw, true);
  assert.equal(insufficient.isGameOver, true);

  const fiftyMoves = readChessRuleStatus(
    new Chess("8/8/8/8/8/8/R7/K6k w - - 100 51"),
  );
  assert.equal(fiftyMoves.isInsufficientMaterial, false);
  assert.equal(fiftyMoves.isDrawByFiftyMoves, true);
  assert.equal(fiftyMoves.isDraw, true);
  assert.equal(fiftyMoves.isGameOver, true);
});

test("never commits a board change after the authoritative game is over", () => {
  const tracker = new ChessGameState();
  const observed = new Chess();
  tracker.observe(projectChessBoard(observed, 0));
  for (const move of [
    "Nf3", "Nf6", "Ng1", "Ng8", "Nf3", "Nf6", "Ng1", "Ng8",
  ]) {
    observed.move(move);
    tracker.observe(projectChessBoard(observed, observed.history().length));
  }
  const terminalFen = observed.fen();
  assert.equal(tracker.getState().status, "tracking");

  const postTerminal = new Chess();
  postTerminal.move("e4");
  const transition = tracker.observe(projectChessBoard(postTerminal, 9));
  const state = tracker.getState();

  assert.equal(transition.kind, "desynchronized");
  assert.equal(transition.reason, "authoritative-game-already-over");
  assert.equal(state.status, "desynced");
  if (state.status !== "desynced") return;
  assert.equal(state.lastTrustedFen, terminalFen);
  assert.equal(state.historyLength, 8);
});
