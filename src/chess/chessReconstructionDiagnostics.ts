import type { ChessReconstructionCandidate } from "./ChessHistoryReconstructor.js";
import type { ChessHistoryReconstructionResult } from "./ChessHistoryReconstructor.js";
import type { MoveHistorySnapshot } from "./moveHistoryTypes.js";

export function formatMoveHistorySnapshotDiagnostics(
  snapshot: MoveHistorySnapshot,
): string {
  return [
    "Move history snapshot",
    `status: ${snapshot.status}`,
    `plies: ${snapshot.plies.length}`,
    `completeFromStart: ${snapshot.completeFromStart}`,
    `source: ${snapshot.source}`,
    `gameId: ${snapshot.gameId ?? "unavailable"}`,
    `sessionEpoch: ${snapshot.sessionEpoch}`,
    `revision: ${snapshot.revision}`,
    `observedBoardRevision: ${snapshot.observedBoardRevision}`,
    `reason: ${snapshot.reason ?? "unavailable"}`,
  ].join("\n");
}

export function formatMoveHistoryDomBlockerDiagnostic(): string {
  return [
    "Move history DOM unavailable",
    "reason: trusted-move-history-dom-unconfirmed",
    "runtimeReconstruction: disabled",
    "nextAction: collect targeted outerHTML via research/online/move-history-reconnaissance.md",
  ].join("\n");
}

export function formatChessHistoryReconstructionDiagnostics(
  result: ChessHistoryReconstructionResult,
): string {
  if (result.kind === "deferred") {
    return [
      "Chess reconstruction deferred",
      `reason: ${result.reason}`,
    ].join("\n");
  }
  if (result.kind === "rejected") {
    return [
      "Chess reconstruction rejected",
      `reason: ${result.reason}`,
      ...(result.failingPlyIndex === undefined
        ? []
        : [`failingPlyIndex: ${result.failingPlyIndex}`]),
    ].join("\n");
  }

  const { candidate } = result;
  return [
    "Chess reconstruction candidate ready",
    `gameId: ${candidate.gameId ?? "unavailable"}`,
    `sessionEpoch: ${candidate.sessionEpoch}`,
    `historyRevision: ${candidate.historyRevision}`,
    `boardRevision: ${candidate.boardRevision}`,
    `historyLength: ${candidate.historyLength}`,
    `fen: ${candidate.fen}`,
    `turn: ${candidate.turn}`,
    "adopted: false",
  ].join("\n");
}

export function formatChessHistoryReconstructionAttempt(context: {
  readonly gameId: string | null;
  readonly sessionEpoch: number;
  readonly historyRevision: number;
  readonly boardRevision: number;
  readonly historyPlies: number;
  readonly boardPieces: number;
}): string {
  return [
    "Chess reconstruction attempt",
    `gameId: ${context.gameId ?? "unavailable"}`,
    `sessionEpoch: ${context.sessionEpoch}`,
    `historyRevision: ${context.historyRevision}`,
    `boardRevision: ${context.boardRevision}`,
    `historyPlies: ${context.historyPlies}`,
    `boardPieces: ${context.boardPieces}`,
  ].join("\n");
}

export function formatChessHistoryReconstructionSucceeded(
  candidate: ChessReconstructionCandidate,
): string {
  return [
    "Chess reconstruction succeeded",
    `gameId: ${candidate.gameId ?? "unavailable"}`,
    `historyLength: ${candidate.historyLength}`,
    `fen: ${candidate.fen}`,
    `turn: ${candidate.turn}`,
  ].join("\n");
}
