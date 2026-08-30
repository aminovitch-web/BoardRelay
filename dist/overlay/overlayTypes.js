export function mapEngineStatus(status) {
    if (status === "idle" || status === "disposed")
        return "ready";
    return status;
}
export function createInitialBoardRelayOverlayViewModel(mode) {
    return {
        connection: "WAITING",
        mode,
        game: { detected: false, gameId: null },
        localColor: null,
        turn: null,
        clocks: { localTime: null, opponentTime: null },
        chess: {
            status: "idle",
            historyLength: null,
            fen: null,
        },
        reconstruction: "unavailable",
        engine: {
            status: "ready",
            modeBlocked: false,
            analysisStatus: null,
            analysisId: null,
            positionId: null,
            depth: null,
            scoreCp: null,
            scoreMate: null,
            bestmove: null,
            pv: [],
            blockedReason: null,
        },
    };
}
//# sourceMappingURL=overlayTypes.js.map