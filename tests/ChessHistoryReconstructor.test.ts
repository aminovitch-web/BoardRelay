import assert from "node:assert/strict";
import test from "node:test";

import { Chess } from "../src/chess/chessJs.js";
import { projectChessBoard } from "../src/chess/chessBoardProjection.js";
import { reconstructChessHistory } from "../src/chess/ChessHistoryReconstructor.js";
import { findMatchingLegalTransition } from "../src/chess/chessTransitionMatcher.js";
import type {
  MoveHistoryPly,
  MoveHistoryReadySnapshot,
  MoveHistorySnapshot,
  MoveHistorySnapshotReason,
  MoveHistoryStatus,
} from "../src/chess/moveHistoryTypes.js";
import type { BoardSnapshot } from "../src/game/types.js";

const GAME_ID = "game-a";
const SESSION_EPOCH = 7;
const BOARD_REVISION = 11;

function chessAfter(moves: readonly string[]): Chess {
  const chess = new Chess();
  for (const notation of moves) chess.move(notation, { strict: true });
  return chess;
}

function pliesAfter(moves: readonly string[]): MoveHistoryPly[] {
  const chess = new Chess();
  return moves.map((notation, index) => {
    const move = chess.move(notation, { strict: true });
    return {
      plyIndex: index + 1,
      moveNumber: Math.floor(index / 2) + 1,
      color: index % 2 === 0 ? "white" : "black",
      notation: move.san,
    };
  });
}

function readyHistory(
  moves: readonly string[],
  overrides: Partial<Pick<
    MoveHistoryReadySnapshot,
    | "gameId"
    | "sessionEpoch"
    | "revision"
    | "timestamp"
    | "source"
    | "plies"
    | "observedBoardRevision"
  >> = {},
): MoveHistoryReadySnapshot {
  return {
    status: "history-ready",
    gameId: GAME_ID,
    sessionEpoch: SESSION_EPOCH,
    revision: 4,
    timestamp: 100,
    source: "synthetic-test",
    observedBoardRevision: BOARD_REVISION,
    completeFromStart: true,
    reason: null,
    plies: pliesAfter(moves),
    ...overrides,
  };
}

function unavailableHistory(
  status: Exclude<MoveHistoryStatus, "history-ready">,
  reason: MoveHistorySnapshotReason,
  plies: readonly MoveHistoryPly[] = [],
): MoveHistorySnapshot {
  return {
    status,
    gameId: GAME_ID,
    sessionEpoch: SESSION_EPOCH,
    revision: 1,
    timestamp: 50,
    source: "unavailable",
    observedBoardRevision: BOARD_REVISION,
    completeFromStart: status === "history-empty",
    reason,
    plies,
  };
}

function request(
  history: MoveHistorySnapshot,
  observedBoard: BoardSnapshot,
) {
  return reconstructChessHistory({
    history,
    observedBoard,
    expectedGameId: GAME_ID,
    expectedSessionEpoch: SESSION_EPOCH,
    boardRevision: BOARD_REVISION,
  });
}

test("defers every non-ready history without creating an authoritative FEN", async (t) => {
  const cases = [
    ["history-empty", "no-moves-observed", "history-empty"],
    ["history-partial", "history-incomplete", "history-incomplete"],
    ["history-hydrating", "history-hydrating", "history-hydrating"],
    [
      "history-unavailable",
      "trusted-move-history-dom-unconfirmed",
      "history-unavailable",
    ],
  ] as const;

  for (const [status, snapshotReason, resultReason] of cases) {
    await t.test(status, () => {
      const result = request(
        unavailableHistory(status, snapshotReason),
        projectChessBoard(new Chess(), 50),
      );
      assert.equal(result.kind, "deferred");
      if (result.kind === "deferred") assert.equal(result.reason, resultReason);
      assert.equal("candidate" in result, false);
    });
  }

  const malformed = request(
    unavailableHistory("history-malformed", "history-malformed"),
    projectChessBoard(new Chess(), 50),
  );
  assert.deepEqual(malformed, {
    kind: "rejected",
    reason: "history-malformed",
  });
});

test("rejects stale session and game contexts before replay", () => {
  const board = projectChessBoard(chessAfter(["e4"]), 1);
  const staleSession = request(
    readyHistory(["e4"], { sessionEpoch: SESSION_EPOCH - 1 }),
    board,
  );
  const staleGame = request(
    readyHistory(["e4"], { gameId: "game-b" }),
    board,
  );

  assert.deepEqual(staleSession, {
    kind: "rejected",
    reason: "history-game-context-mismatch",
  });
  assert.deepEqual(staleGame, {
    kind: "rejected",
    reason: "history-game-context-mismatch",
  });
});

test("rejects a history that does not start at move 1 white or contains a gap", () => {
  const canonical = pliesAfter(["e4", "e5", "Nf3"]);
  const startsLate = canonical.map((ply) => ({
    ...ply,
    plyIndex: ply.plyIndex + 28,
    moveNumber: ply.moveNumber + 14,
  }));
  const gap = canonical.filter((ply) => ply.plyIndex !== 2);
  const wrongColor = canonical.map((ply) => ply.plyIndex === 2
    ? { ...ply, color: "white" as const }
    : ply);

  for (const plies of [startsLate, gap, wrongColor]) {
    const result = request(
      readyHistory([], { plies }),
      projectChessBoard(chessAfter(["e4", "e5", "Nf3"]), 3),
    );
    assert.deepEqual(result, {
      kind: "rejected",
      reason: "history-sequence-invalid",
    });
  }
});

test("replays a canonical normal history into a board-matched candidate", () => {
  const moves = ["e4", "e5", "Nf3", "Nc6"];
  const expected = chessAfter(moves);
  const result = request(
    readyHistory(moves),
    projectChessBoard(expected, 200),
  );

  assert.equal(result.kind, "candidate-ready");
  if (result.kind !== "candidate-ready") return;
  assert.equal(result.candidate.fen, expected.fen());
  assert.equal(result.candidate.turn, "white");
  assert.equal(result.candidate.historyLength, 4);
  assert.deepEqual(result.candidate.history.map((move) => move.san), moves);
  assert.equal(result.candidate.gameId, GAME_ID);
  assert.equal(result.candidate.sessionEpoch, SESSION_EPOCH);
  assert.equal(result.candidate.historyRevision, 4);
  assert.equal(result.candidate.boardRevision, BOARD_REVISION);
  assert.equal(result.candidate.chess.fen(), expected.fen());
});

test("replays captures without weakening exact board matching", () => {
  const moves = ["e4", "d5", "exd5", "Qxd5", "Nc3"];
  const result = request(
    readyHistory(moves),
    projectChessBoard(chessAfter(moves), 5),
  );

  assert.equal(result.kind, "candidate-ready");
  if (result.kind !== "candidate-ready") return;
  assert.deepEqual(
    result.candidate.history.filter((move) => move.isCapture).map((move) => move.uci),
    ["e4d5", "d8d5"],
  );
});

test("replays white and black kingside castling", () => {
  const moves = [
    "e4", "e5", "Nf3", "Nc6", "Bc4", "Nf6", "O-O", "Be7", "Re1", "O-O",
  ];
  const result = request(
    readyHistory(moves),
    projectChessBoard(chessAfter(moves), moves.length),
  );

  assert.equal(result.kind, "candidate-ready");
  if (result.kind !== "candidate-ready") return;
  assert.deepEqual(
    result.candidate.history
      .filter((move) => move.isKingsideCastle)
      .map((move) => `${move.color}:${move.san}`),
    ["white:O-O", "black:O-O"],
  );
});

test("replays white and black queenside castling", () => {
  const moves = [
    "d4", "d5", "Nc3", "Nc6", "Bf4", "Bf5", "Qd2", "Qd7", "O-O-O", "O-O-O",
  ];
  const result = request(
    readyHistory(moves),
    projectChessBoard(chessAfter(moves), moves.length),
  );

  assert.equal(result.kind, "candidate-ready");
  if (result.kind !== "candidate-ready") return;
  assert.deepEqual(
    result.candidate.history
      .filter((move) => move.isQueensideCastle)
      .map((move) => `${move.color}:${move.san}`),
    ["white:O-O-O", "black:O-O-O"],
  );
});

test("keeps castling rights lost when rooks return to their original squares", () => {
  const moves = ["Nf3", "Nf6", "Rg1", "Rg8", "Rh1", "Rh8"];
  const result = request(
    readyHistory(moves),
    projectChessBoard(chessAfter(moves), moves.length),
  );

  assert.equal(result.kind, "candidate-ready");
  if (result.kind !== "candidate-ready") return;
  assert.equal(result.candidate.fen.split(" ")[2], "Qq");
});

test("preserves the chess.js en-passant square and FEN counters from replay", () => {
  const moves = ["e4", "a6", "e5", "d5"];
  const result = request(
    readyHistory(moves),
    projectChessBoard(chessAfter(moves), moves.length),
  );

  assert.equal(result.kind, "candidate-ready");
  if (result.kind !== "candidate-ready") return;
  const fields = result.candidate.fen.split(" ");
  assert.equal(fields[3], "d6");
  assert.equal(fields[4], "0");
  assert.equal(fields[5], "3");
});

test("replays every promotion choice including capture-promotion", async (t) => {
  for (const promotion of ["Q", "R", "B", "N"] as const) {
    await t.test(`promotion to ${promotion}`, () => {
      const moves = [
        "a4", "h5", "a5", "h4", "a6", "h3", "axb7", "hxg2", `bxa8=${promotion}`,
      ];
      const result = request(
        readyHistory(moves),
        projectChessBoard(chessAfter(moves), moves.length),
      );

      assert.equal(result.kind, "candidate-ready");
      if (result.kind !== "candidate-ready") return;
      const lastMove = result.candidate.history.at(-1);
      assert.equal(lastMove?.san, `bxa8=${promotion}`);
      assert.equal(lastMove?.isCapture, true);
      assert.equal(lastMove?.isPromotion, true);
    });
  }
});

test("preserves halfmove, fullmove, and repetition state in the candidate Chess", () => {
  const moves = [
    "Nf3", "Nf6", "Ng1", "Ng8", "Nf3", "Nf6", "Ng1", "Ng8",
  ];
  const result = request(
    readyHistory(moves),
    projectChessBoard(chessAfter(moves), moves.length),
  );

  assert.equal(result.kind, "candidate-ready");
  if (result.kind !== "candidate-ready") return;
  const fields = result.candidate.fen.split(" ");
  assert.equal(fields[4], "8");
  assert.equal(fields[5], "5");
  assert.equal(result.candidate.chess.isThreefoldRepetition(), true);
  assert.equal(result.candidate.chess.isDraw(), true);
});

test("rejects malformed, ambiguous shorthand, and illegal notation atomically", () => {
  const malformed = readyHistory(["e4"], {
    plies: [{ ...pliesAfter(["e4"])[0]!, notation: " e4" }],
  });
  const ambiguousPrefix = pliesAfter(["Nf3", "Nf6", "d3", "d6"]);
  const ambiguous = readyHistory([], {
    plies: [
      ...ambiguousPrefix,
      {
        plyIndex: 5,
        moveNumber: 3,
        color: "white",
        notation: "Nd2",
      },
    ],
  });
  const illegal = readyHistory([], {
    plies: [{
      plyIndex: 1,
      moveNumber: 1,
      color: "white",
      notation: "e5",
    }],
  });

  assert.deepEqual(
    request(malformed, projectChessBoard(chessAfter(["e4"]), 1)),
    { kind: "rejected", reason: "malformed-history-move", failingPlyIndex: 1 },
  );
  for (const history of [ambiguous, illegal]) {
    const result = request(history, projectChessBoard(chessAfter(["e4"]), 1));
    assert.equal(result.kind, "rejected");
    if (result.kind === "rejected") {
      assert.equal(result.reason, "illegal-history-move");
      assert.ok(result.failingPlyIndex !== undefined);
    }
    assert.equal("candidate" in result, false);
  }
});

test("rejects a legal history whose exact final board differs", () => {
  const result = request(
    readyHistory(["e4"]),
    projectChessBoard(chessAfter(["d4"]), 1),
  );
  assert.deepEqual(result, {
    kind: "rejected",
    reason: "history-board-mismatch",
  });
});

test("defers an old history/board race and succeeds only after the compatible revision", () => {
  const advancedBoard = projectChessBoard(chessAfter(["e4", "e5"]), 2);
  const stale = request(readyHistory(["e4"], { revision: 8 }), advancedBoard);
  const current = request(readyHistory(["e4", "e5"], { revision: 9 }), advancedBoard);

  assert.deepEqual(stale, {
    kind: "rejected",
    reason: "history-board-mismatch",
  });
  assert.equal(current.kind, "candidate-ready");
  if (current.kind === "candidate-ready") {
    assert.equal(current.candidate.historyRevision, 9);
  }
});

test("rejects a stale history revision even when repetition returns to the same board", () => {
  const oneCycle = ["Nf3", "Nf6", "Ng1", "Ng8"];
  const twoCycles = [...oneCycle, ...oneCycle];
  const repeatedBoard = projectChessBoard(chessAfter(twoCycles), twoCycles.length);
  const stale = request(readyHistory(oneCycle, {
    revision: 8,
    observedBoardRevision: BOARD_REVISION - 1,
  }), repeatedBoard);
  const current = request(readyHistory(twoCycles, {
    revision: 9,
    observedBoardRevision: BOARD_REVISION,
  }), repeatedBoard);

  assert.deepEqual(stale, {
    kind: "rejected",
    reason: "history-board-revision-mismatch",
  });
  assert.equal(current.kind, "candidate-ready");
  if (current.kind === "candidate-ready") {
    assert.equal(current.candidate.chess.isThreefoldRepetition(), true);
  }
});

test("the untouched candidate can match the next single live move", () => {
  const reconstructedMoves = ["e4", "e5", "Nf3", "Nc6"];
  const result = request(
    readyHistory(reconstructedMoves),
    projectChessBoard(chessAfter(reconstructedMoves), reconstructedMoves.length),
  );
  assert.equal(result.kind, "candidate-ready");
  if (result.kind !== "candidate-ready") return;

  const nextBoard = projectChessBoard(
    chessAfter([...reconstructedMoves, "Bb5"]),
    reconstructedMoves.length + 1,
  );
  const next = findMatchingLegalTransition(result.candidate.chess, nextBoard);
  assert.equal(next.kind, "unique-match");
  if (next.kind === "unique-match") assert.equal(next.candidate.move.san, "Bb5");
  assert.equal(result.candidate.historyLength, 4);
});
