import { Chess } from "./chessJs.js";
import { projectChessBoard } from "./chessBoardProjection.js";
import { toCommittedChessMove } from "./chessTransitionMatcher.js";
import { sameBoardPosition } from "../game/boardSnapshot.js";
function deferredReason(status) {
    switch (status) {
        case "history-empty": return "history-empty";
        case "history-partial": return "history-incomplete";
        case "history-hydrating": return "history-hydrating";
        case "history-unavailable": return "history-unavailable";
    }
}
function hasExpectedSequence(plies) {
    if (plies.length === 0)
        return false;
    return plies.every((ply, index) => (Number.isInteger(ply.plyIndex)
        && ply.plyIndex === index + 1
        && Number.isInteger(ply.moveNumber)
        && ply.moveNumber === Math.floor(index / 2) + 1
        && ply.color === (index % 2 === 0 ? "white" : "black")));
}
function isMalformedNotation(notation) {
    return notation.length === 0
        || notation !== notation.trim()
        || /\s|[\u0000-\u001f\u007f]/u.test(notation);
}
function applyCanonicalMove(chess, move) {
    const applied = chess.move({
        from: move.from,
        to: move.to,
        ...(move.promotion === undefined ? {} : { promotion: move.promotion }),
    });
    if (applied.san !== move.san || applied.after !== move.after) {
        throw new Error("Replayed chess move differs from canonical legal candidate");
    }
    return applied;
}
export function reconstructChessHistory(request) {
    const { history, observedBoard } = request;
    if (history.status !== "history-ready") {
        if (history.status === "history-malformed") {
            return { kind: "rejected", reason: "history-malformed" };
        }
        return { kind: "deferred", reason: deferredReason(history.status) };
    }
    if (history.sessionEpoch !== request.expectedSessionEpoch
        || history.gameId !== request.expectedGameId) {
        return { kind: "rejected", reason: "history-game-context-mismatch" };
    }
    if (history.observedBoardRevision !== request.boardRevision) {
        return { kind: "rejected", reason: "history-board-revision-mismatch" };
    }
    if (!history.completeFromStart || !hasExpectedSequence(history.plies)) {
        return { kind: "rejected", reason: "history-sequence-invalid" };
    }
    const chess = new Chess();
    const committedHistory = [];
    for (const ply of history.plies) {
        if (isMalformedNotation(ply.notation)) {
            return {
                kind: "rejected",
                reason: "malformed-history-move",
                failingPlyIndex: ply.plyIndex,
            };
        }
        const matching = chess.moves({ verbose: true })
            .filter((move) => move.san === ply.notation);
        if (matching.length !== 1) {
            return {
                kind: "rejected",
                reason: "illegal-history-move",
                failingPlyIndex: ply.plyIndex,
            };
        }
        const match = matching[0];
        if (match === undefined) {
            throw new Error("Unique canonical chess move is unavailable");
        }
        committedHistory.push(toCommittedChessMove(applyCanonicalMove(chess, match)));
    }
    if (!sameBoardPosition(projectChessBoard(chess, observedBoard.timestamp), observedBoard)) {
        return { kind: "rejected", reason: "history-board-mismatch" };
    }
    return {
        kind: "candidate-ready",
        candidate: {
            chess,
            history: committedHistory,
            historyLength: committedHistory.length,
            fen: chess.fen(),
            turn: chess.turn() === "w" ? "white" : "black",
            gameId: history.gameId,
            sessionEpoch: history.sessionEpoch,
            historyRevision: history.revision,
            boardRevision: request.boardRevision,
        },
    };
}
//# sourceMappingURL=ChessHistoryReconstructor.js.map