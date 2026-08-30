export function formatMoveHistorySnapshotDiagnostics(snapshot) {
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
export function formatMoveHistoryDomBlockerDiagnostic() {
    return [
        "Move history DOM unavailable",
        "reason: trusted-move-history-dom-unconfirmed",
        "runtimeReconstruction: disabled",
        "nextAction: collect targeted outerHTML via research/online/move-history-reconnaissance.md",
    ].join("\n");
}
export function formatChessHistoryReconstructionDiagnostics(result) {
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
export function formatChessHistoryReconstructionAttempt(context) {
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
export function formatChessHistoryReconstructionSucceeded(candidate) {
    return [
        "Chess reconstruction succeeded",
        `gameId: ${candidate.gameId ?? "unavailable"}`,
        `historyLength: ${candidate.historyLength}`,
        `fen: ${candidate.fen}`,
        `turn: ${candidate.turn}`,
    ].join("\n");
}
//# sourceMappingURL=chessReconstructionDiagnostics.js.map