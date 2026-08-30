import assert from "node:assert/strict";
import test from "node:test";

import type { ClockSnapshot } from "../src/chesscom/clockReader.js";
import {
  deriveClockContext,
  deriveGameStateSummary,
  deriveRelativePieceContext,
  formatAuthenticatedIdentity,
  formatClockContext,
  formatGameStateSummary,
  formatPlayerContext,
  formatPlayerContextMismatch,
} from "../src/chesscom/playerDiagnostics.js";
import type {
  PlayerContext,
  PlayerContextMismatch,
} from "../src/chesscom/playerContextReader.js";
import type { BoardSnapshot, Color, PieceState, Square } from "../src/game/types.js";

const SQUARES: readonly Square[] = [
  "a1", "b1", "c1", "d1", "e1", "f1", "g1", "h1",
  "a2", "b2", "c2", "d2", "e2", "f2", "g2", "h2",
  "a7", "b7", "c7", "d7", "e7", "f7", "g7", "h7",
  "a8", "b8", "c8", "d8", "e8", "f8", "g8", "h8",
  "a3", "b3", "c3", "d3", "e3", "f3", "g3", "h3",
];

function snapshotCounts(white: number, black: number): BoardSnapshot {
  const pieces: PieceState[] = [];
  for (let index = 0; index < white; index++) {
    const square = SQUARES[index];
    if (square === undefined) throw new Error("white fixture exceeds square list");
    pieces.push({ color: "white", type: "pawn", square });
  }
  for (let index = 0; index < black; index++) {
    const square = SQUARES[white + index];
    if (square === undefined) throw new Error("black fixture exceeds square list");
    pieces.push({ color: "black", type: "pawn", square });
  }
  return { pieces, timestamp: 30 };
}

function playerContext(
  localColor: Color,
  mismatches: readonly PlayerContextMismatch[] = [],
): PlayerContext {
  const opponentColor: Color = localColor === "white" ? "black" : "white";
  return {
    authenticated: {
      kind: "available",
      username: "Dalkoniow",
      source: "sidebar-member-link",
    },
    local: {
      username: "Dalkoniow",
      position: "bottom",
      color: localColor,
      rating: 615,
    },
    opponent: {
      username: "varaa2",
      position: "top",
      color: opponentColor,
      rating: 402,
    },
    unavailableReason: null,
    mismatches,
    timestamp: 30,
  };
}

function clocks(): ClockSnapshot {
  return {
    white: "9:58",
    black: "10:00",
    activeColor: "white",
    timestamp: 30,
  };
}

test("maps clocks to local and opponent for either local color", () => {
  assert.deepEqual(deriveClockContext(clocks(), playerContext("white")), {
    kind: "available",
    localColor: "white",
    localTime: "9:58",
    opponentColor: "black",
    opponentTime: "10:00",
  });
  assert.deepEqual(deriveClockContext(clocks(), playerContext("black")), {
    kind: "available",
    localColor: "black",
    localTime: "10:00",
    opponentColor: "white",
    opponentTime: "9:58",
  });
});

test("maps board counts and missing pieces to either local color", () => {
  const snapshot = snapshotCounts(13, 10);

  assert.deepEqual(deriveRelativePieceContext(snapshot, playerContext("white")), {
    kind: "available",
    whitePieces: 13,
    blackPieces: 10,
    localColor: "white",
    localPieces: 13,
    localMissing: 3,
    opponentColor: "black",
    opponentPieces: 10,
    opponentMissing: 6,
  });
  assert.deepEqual(deriveRelativePieceContext(snapshot, playerContext("black")), {
    kind: "available",
    whitePieces: 13,
    blackPieces: 10,
    localColor: "black",
    localPieces: 10,
    localMissing: 6,
    opponentColor: "white",
    opponentPieces: 13,
    opponentMissing: 3,
  });
});

test("an unavailable authenticated identity blocks all relative associations", () => {
  const unavailable: PlayerContext = {
    authenticated: {
      kind: "unavailable",
      reason: "authenticated-member-link-not-found",
    },
    local: { username: null, position: null, color: null, rating: null },
    opponent: { username: null, position: null, color: null, rating: null },
    unavailableReason: "authenticated-member-link-not-found",
    mismatches: [],
    timestamp: 30,
  };

  assert.deepEqual(deriveClockContext(clocks(), unavailable), {
    kind: "unavailable",
    reason: "authenticated-member-link-not-found",
    localColor: null,
    localTime: null,
    opponentColor: null,
    opponentTime: null,
  });
  assert.deepEqual(deriveRelativePieceContext(snapshotCounts(13, 10), unavailable), {
    kind: "unavailable",
    reason: "authenticated-member-link-not-found",
    whitePieces: 13,
    blackPieces: 10,
    localColor: null,
    localPieces: null,
    localMissing: null,
    opponentColor: null,
    opponentPieces: null,
    opponentMissing: null,
  });
});

test("a clock color mismatch blocks relative values while raw color values remain available", () => {
  const mismatch: PlayerContextMismatch = {
    kind: "ambiguous-clock-color",
    position: "bottom",
  };
  const context = playerContext("white", [mismatch]);

  assert.equal(deriveClockContext(clocks(), context).kind, "unavailable");
  assert.deepEqual(deriveRelativePieceContext(snapshotCounts(13, 10), context), {
    kind: "unavailable",
    reason: "player-context-mismatch",
    whitePieces: 13,
    blackPieces: 10,
    localColor: null,
    localPieces: null,
    localMissing: null,
    opponentColor: null,
    opponentPieces: null,
    opponentMissing: null,
  });
});

test("non-standard piece totals never produce negative missing values", () => {
  const result = deriveRelativePieceContext(snapshotCounts(17, 10), playerContext("white"));

  assert.deepEqual(result, {
    kind: "unavailable",
    reason: "non-standard-board-piece-count",
    whitePieces: 17,
    blackPieces: 10,
    localColor: null,
    localPieces: null,
    localMissing: null,
    opponentColor: null,
    opponentPieces: null,
    opponentMissing: null,
  });
});

test("formats authenticated identity and player context exactly", () => {
  const context = playerContext("white");

  assert.equal(formatAuthenticatedIdentity(context.authenticated), [
    "Authenticated identity",
    "username: Dalkoniow",
    "source: sidebar-member-link",
  ].join("\n"));
  assert.equal(formatPlayerContext(context), [
    "Player context",
    "localUsername: Dalkoniow",
    "localPosition: bottom",
    "localColor: white",
    "opponentUsername: varaa2",
    "opponentPosition: top",
    "opponentColor: black",
  ].join("\n"));
});

test("formats authenticated and player context unavailability without inventing values", () => {
  const context: PlayerContext = {
    authenticated: {
      kind: "unavailable",
      reason: "authenticated-member-links-conflict",
    },
    local: { username: null, position: null, color: null, rating: null },
    opponent: { username: null, position: null, color: null, rating: null },
    unavailableReason: "authenticated-member-links-conflict",
    mismatches: [],
    timestamp: 30,
  };

  assert.equal(
    formatAuthenticatedIdentity(context.authenticated),
    "Authenticated identity unavailable: authenticated-member-links-conflict",
  );
  assert.equal(
    formatPlayerContext(context),
    "Player context unavailable: authenticated-member-links-conflict",
  );
});

test("formats clock color mismatches exactly", () => {
  assert.equal(formatPlayerContextMismatch({
    kind: "ambiguous-clock-color",
    position: "bottom",
  }), [
    "Player context mismatch",
    "kind: ambiguous-clock-color",
    "position: bottom",
  ].join("\n"));
});

test("formats clock context and the complete game state summary exactly", () => {
  const context = playerContext("white");
  const clockContext = deriveClockContext(clocks(), context);
  const summary = deriveGameStateSummary(snapshotCounts(16, 16), clocks(), context);

  assert.equal(formatClockContext(clockContext), [
    "Clock context",
    "localTime: 9:58",
    "opponentTime: 10:00",
  ].join("\n"));
  assert.equal(formatGameStateSummary(summary), [
    "Game state summary",
    "localUsername: Dalkoniow",
    "localColor: white",
    "localTime: 9:58",
    "localPieces: 16",
    "localMissing: 0",
    "opponentUsername: varaa2",
    "opponentColor: black",
    "opponentTime: 10:00",
    "opponentPieces: 16",
    "opponentMissing: 0",
  ].join("\n"));
});

test("formats relative diagnostics as unavailable when identity cannot be resolved", () => {
  const context: PlayerContext = {
    ...playerContext("white"),
    local: { username: null, position: null, color: null, rating: null },
    opponent: { username: null, position: null, color: null, rating: null },
    unavailableReason: "authenticated-player-not-found",
  };

  assert.equal(
    formatClockContext(deriveClockContext(clocks(), context)),
    "Clock context unavailable: authenticated-player-not-found",
  );
  assert.equal(
    formatGameStateSummary(deriveGameStateSummary(snapshotCounts(16, 16), clocks(), context)),
    "Game state summary unavailable: authenticated-player-not-found",
  );
});
