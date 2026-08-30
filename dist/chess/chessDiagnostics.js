export function formatChessObservationDiagnostics(result) {
    switch (result.kind) {
        case "initialized":
            return [{
                    level: "info",
                    message: [
                        "Chess state initialized",
                        `status: ${result.state.status}`,
                        `fen: ${result.state.fen}`,
                        `turn: ${result.state.turn}`,
                        `historyLength: ${result.state.historyLength}`,
                    ].join("\n"),
                }];
        case "unchanged":
            return [{
                    level: "debug",
                    message: [
                        "Chess state unchanged",
                        "reason: observed-board-equals-authoritative-board",
                    ].join("\n"),
                }];
        case "move-committed":
            return [
                {
                    level: "debug",
                    message: `Chess transition candidates\ncount: ${result.candidateCount}`,
                },
                {
                    level: "info",
                    message: [
                        "Chess move committed",
                        `san: ${result.move.san}`,
                        `uci: ${result.move.uci}`,
                        `fen: ${result.state.fen}`,
                        `turn: ${result.state.turn}`,
                    ].join("\n"),
                },
            ];
        case "reconstruction-required":
            return [{
                    level: "warn",
                    message: [
                        "Chess reconstruction required",
                        `reason: ${result.reason}`,
                        "authoritativeFen: unavailable",
                    ].join("\n"),
                }];
        case "desynchronized":
            return [
                ...(result.candidateCount === null ? [] : [{
                        level: "debug",
                        message: `Chess transition candidates\ncount: ${result.candidateCount}`,
                    }]),
                {
                    level: "warn",
                    message: [
                        "Chess state desynchronized",
                        `reason: ${result.reason}`,
                        `lastTrustedFen: ${result.state.lastTrustedFen}`,
                    ].join("\n"),
                },
            ];
        case "recovered":
            return [{
                    level: "info",
                    message: [
                        "Chess state recovered",
                        `reason: ${result.reason}`,
                    ].join("\n"),
                }];
    }
}
export function formatChessStateDiagnostics(state) {
    return [
        "Chess state",
        `status: ${state.status}`,
        `fen: ${state.fen}`,
        `turn: ${state.turn}`,
        `historyLength: ${state.historyLength}`,
        `lastMoveSan: ${state.lastMove?.san ?? "unavailable"}`,
        `lastMoveUci: ${state.lastMove?.uci ?? "unavailable"}`,
        `check: ${state.isCheck}`,
        `checkmate: ${state.isCheckmate}`,
        `stalemate: ${state.isStalemate}`,
        `draw: ${state.isDraw}`,
        `gameOver: ${state.isGameOver}`,
    ].join("\n");
}
export function formatChessTurnMismatch(chessTurn, domTurn) {
    return [
        "Chess turn mismatch",
        `chessTurn: ${chessTurn}`,
        `domTurn: ${domTurn}`,
        "action: warning-only",
    ].join("\n");
}
//# sourceMappingURL=chessDiagnostics.js.map