import assert from "node:assert/strict";
import test from "node:test";

import { ChessGameState } from "../src/chess/ChessGameState.js";
import { Chess } from "../src/chess/chessJs.js";
import { projectChessBoard } from "../src/chess/chessBoardProjection.js";
import {
  formatChessObservationDiagnostics,
  formatChessStateDiagnostics,
  formatChessTurnMismatch,
} from "../src/chess/chessDiagnostics.js";
import { createBoardSnapshot } from "../src/game/boardSnapshot.js";

test("formats initialization, unchanged, and committed move diagnostics exactly", () => {
  const tracker = new ChessGameState();
  const observed = new Chess();
  const initialized = tracker.observe(projectChessBoard(observed, 0));
  assert.deepEqual(formatChessObservationDiagnostics(initialized), [{
    level: "info",
    message: [
      "Chess state initialized",
      "status: tracking",
      `fen: ${new Chess().fen()}`,
      "turn: white",
      "historyLength: 0",
    ].join("\n"),
  }]);

  assert.deepEqual(
    formatChessObservationDiagnostics(tracker.observe(projectChessBoard(observed, 1))),
    [{
      level: "debug",
      message: [
        "Chess state unchanged",
        "reason: observed-board-equals-authoritative-board",
      ].join("\n"),
    }],
  );

  observed.move("e4");
  const committed = tracker.observe(projectChessBoard(observed, 2));
  assert.deepEqual(formatChessObservationDiagnostics(committed), [
    {
      level: "debug",
      message: "Chess transition candidates\ncount: 1",
    },
    {
      level: "info",
      message: [
        "Chess move committed",
        "san: e4",
        "uci: e2e4",
        `fen: ${observed.fen()}`,
        "turn: black",
      ].join("\n"),
    },
  ]);
});

test("formats reconstruction, desync, and recovery without claiming a FEN", () => {
  const midgame = new Chess();
  midgame.move("e4");
  const reconstruction = new ChessGameState().observe(projectChessBoard(midgame, 1));
  assert.deepEqual(formatChessObservationDiagnostics(reconstruction), [{
    level: "warn",
    message: [
      "Chess reconstruction required",
      "reason: non-initial-board-without-history",
      "authoritativeFen: unavailable",
    ].join("\n"),
  }]);

  const tracker = new ChessGameState();
  const initial = projectChessBoard(new Chess(), 0);
  tracker.observe(initial);
  const impossible = createBoardSnapshot(
    initial.pieces.map((piece) => piece.square === "e2"
      ? { ...piece, square: "e5" as const }
      : piece),
    2,
  );
  const desync = tracker.observe(impossible);
  assert.deepEqual(formatChessObservationDiagnostics(desync), [
    {
      level: "debug",
      message: "Chess transition candidates\ncount: 0",
    },
    {
      level: "warn",
      message: [
        "Chess state desynchronized",
        "reason: no-legal-transition-matches-observed-board",
        `lastTrustedFen: ${new Chess().fen()}`,
      ].join("\n"),
    },
  ]);

  const recovered = tracker.observe(initial);
  assert.deepEqual(formatChessObservationDiagnostics(recovered), [{
    level: "info",
    message: [
      "Chess state recovered",
      "reason: observed-board-matches-last-trusted-state",
    ].join("\n"),
  }]);
});

test("formats the tracking state and DOM turn mismatch separately", () => {
  const tracker = new ChessGameState();
  tracker.observe(projectChessBoard(new Chess(), 0));
  const state = tracker.getState();
  assert.equal(state.status, "tracking");
  if (state.status !== "tracking") return;

  assert.equal(formatChessStateDiagnostics(state), [
    "Chess state",
    "status: tracking",
    `fen: ${state.fen}`,
    "turn: white",
    "historyLength: 0",
    "lastMoveSan: unavailable",
    "lastMoveUci: unavailable",
    "check: false",
    "checkmate: false",
    "stalemate: false",
    "draw: false",
    "gameOver: false",
  ].join("\n"));
  assert.equal(formatChessTurnMismatch("white", "black"), [
    "Chess turn mismatch",
    "chessTurn: white",
    "domTurn: black",
    "action: warning-only",
  ].join("\n"));
});

test("does not invent a candidate count while waiting for exact desync recovery", () => {
  const tracker = new ChessGameState();
  const initial = projectChessBoard(new Chess(), 0);
  tracker.observe(initial);
  tracker.observe(createBoardSnapshot(
    initial.pieces.map((piece) => piece.square === "e2"
      ? { ...piece, square: "e5" as const }
      : piece),
    1,
  ));
  const e4 = new Chess();
  e4.move("e4");

  const stillDesynced = tracker.observe(projectChessBoard(e4, 2));

  assert.deepEqual(formatChessObservationDiagnostics(stillDesynced), [{
    level: "warn",
    message: [
      "Chess state desynchronized",
      "reason: observed-board-still-mismatched",
      `lastTrustedFen: ${new Chess().fen()}`,
    ].join("\n"),
  }]);
});
