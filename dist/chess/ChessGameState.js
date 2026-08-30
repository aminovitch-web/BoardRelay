import { Chess } from "./chessJs.js";
import { projectChessBoard } from "./chessBoardProjection.js";
import { findMatchingLegalTransition, } from "./chessTransitionMatcher.js";
import { createBoardSnapshot, sameBoardPosition, } from "../game/boardSnapshot.js";
function copyBoard(snapshot) {
    return createBoardSnapshot(snapshot.pieces, snapshot.timestamp);
}
function copyMove(move) {
    return {
        ...move,
        ...(move.rookMove === undefined ? {} : { rookMove: { ...move.rookMove } }),
    };
}
function promotionSymbol(piece) {
    switch (piece) {
        case "queen": return "q";
        case "rook": return "r";
        case "bishop": return "b";
        case "knight": return "n";
        case "pawn":
        case "king":
            throw new Error(`Invalid promotion piece: ${piece}`);
    }
}
function candidateCount(match) {
    switch (match.kind) {
        case "unchanged": return 0;
        case "unique-match": return 1;
        case "no-match": return 0;
        case "ambiguous": return match.candidates.length;
    }
}
export function readChessRuleStatus(chess) {
    return {
        isCheck: chess.inCheck(),
        isCheckmate: chess.isCheckmate(),
        isStalemate: chess.isStalemate(),
        isGameOver: chess.isGameOver(),
        isDraw: chess.isDraw(),
        isDrawByFiftyMoves: chess.isDrawByFiftyMoves(),
        isInsufficientMaterial: chess.isInsufficientMaterial(),
        isThreefoldRepetition: chess.isThreefoldRepetition(),
    };
}
export class ChessGameState {
    status = "idle";
    chess = null;
    history = [];
    reconstructionReason = null;
    desyncReason = null;
    observedBoard = null;
    getState() {
        if (this.status === "idle")
            return { status: "idle", fen: null };
        if (this.status === "tracking")
            return this.trackingState();
        if (this.status === "reconstruction-required") {
            if (this.reconstructionReason === null || this.observedBoard === null) {
                throw new Error("Invalid reconstruction-required chess state");
            }
            return {
                status: "reconstruction-required",
                fen: null,
                lastTrustedFen: null,
                reason: this.reconstructionReason,
                observedBoard: copyBoard(this.observedBoard),
            };
        }
        if (this.chess === null ||
            this.desyncReason === null ||
            this.observedBoard === null) {
            throw new Error("Invalid desynchronized chess state");
        }
        const history = this.history.map(copyMove);
        return {
            status: "desynced",
            fen: null,
            lastTrustedFen: this.chess.fen(),
            historyLength: history.length,
            lastMove: history.at(-1) ?? null,
            history,
            reason: this.desyncReason,
            observedBoard: copyBoard(this.observedBoard),
        };
    }
    observe(snapshot, context = {}) {
        if (this.status === "idle")
            return this.initialize(snapshot);
        if (context.sessionTransition === "first-concrete-game-id"
            && (this.status === "reconstruction-required"
                || this.status === "desynced")) {
            this.reset();
            return this.initialize(snapshot);
        }
        if (this.status === "reconstruction-required") {
            this.observedBoard = copyBoard(snapshot);
            const state = this.getState();
            if (state.status !== "reconstruction-required") {
                throw new Error("Invalid reconstruction transition");
            }
            return {
                kind: "reconstruction-required",
                reason: state.reason,
                state,
            };
        }
        if (this.status === "desynced")
            return this.tryRecover(snapshot);
        const result = this.track(snapshot, context);
        if (context.sessionTransition === "first-concrete-game-id"
            && (result.kind === "reconstruction-required"
                || result.kind === "desynchronized")) {
            this.reset();
            return this.initialize(snapshot);
        }
        return result;
    }
    reset() {
        this.status = "idle";
        this.chess = null;
        this.history = [];
        this.reconstructionReason = null;
        this.desyncReason = null;
        this.observedBoard = null;
    }
    adoptReconstruction(candidate, observedBoard) {
        if (this.status !== "reconstruction-required" || this.observedBoard === null) {
            return { kind: "rejected", reason: "tracker-not-awaiting-reconstruction" };
        }
        if (!sameBoardPosition(this.observedBoard, observedBoard)) {
            return { kind: "rejected", reason: "observed-board-mismatch" };
        }
        if (candidate.historyLength !== candidate.history.length
            || candidate.fen !== candidate.chess.fen()
            || candidate.turn !== (candidate.chess.turn() === "w" ? "white" : "black")
            || !sameBoardPosition(projectChessBoard(candidate.chess, observedBoard.timestamp), observedBoard)) {
            return { kind: "rejected", reason: "candidate-incoherent" };
        }
        this.status = "tracking";
        this.chess = candidate.chess;
        this.history = candidate.history.map(copyMove);
        this.reconstructionReason = null;
        this.desyncReason = null;
        this.observedBoard = null;
        return { kind: "reconstructed", state: this.trackingState() };
    }
    initialize(snapshot) {
        const initialChess = new Chess();
        if (!sameBoardPosition(projectChessBoard(initialChess, snapshot.timestamp), snapshot)) {
            return this.requireReconstruction(snapshot, "non-initial-board-without-history");
        }
        this.status = "tracking";
        this.chess = initialChess;
        const state = this.trackingState();
        return { kind: "initialized", state };
    }
    track(snapshot, context) {
        const chess = this.requireChess();
        if (chess.isGameOver()) {
            if (sameBoardPosition(projectChessBoard(chess, snapshot.timestamp), snapshot)) {
                return { kind: "unchanged", state: this.trackingState() };
            }
            return this.desynchronize(snapshot, "authoritative-game-already-over", null);
        }
        const match = findMatchingLegalTransition(chess, snapshot);
        if (match.kind === "unchanged") {
            return { kind: "unchanged", state: this.trackingState() };
        }
        if (match.kind === "unique-match") {
            const move = match.candidate.move;
            const applied = chess.move({
                from: move.from,
                to: move.to,
                ...(move.promotion === undefined
                    ? {}
                    : { promotion: promotionSymbol(move.promotion) }),
            });
            if (applied.after !== match.candidate.fenAfter || chess.fen() !== move.fenAfter) {
                throw new Error("Committed chess move differs from the matched candidate");
            }
            const committed = copyMove(move);
            this.history.push(committed);
            const state = this.trackingState();
            return {
                kind: "move-committed",
                candidateCount: 1,
                move: copyMove(committed),
                state,
            };
        }
        if (context.domTransition === "full-resync" &&
            this.history.length === 0) {
            return this.requireReconstruction(snapshot, "initialization-discontinuity");
        }
        const reason = match.kind === "ambiguous"
            ? "multiple-legal-transitions-match-observed-board"
            : "no-legal-transition-matches-observed-board";
        return this.desynchronize(snapshot, reason, candidateCount(match));
    }
    tryRecover(snapshot) {
        const chess = this.requireChess();
        if (sameBoardPosition(projectChessBoard(chess, snapshot.timestamp), snapshot)) {
            this.status = "tracking";
            this.desyncReason = null;
            this.observedBoard = null;
            return {
                kind: "recovered",
                reason: "observed-board-matches-last-trusted-state",
                state: this.trackingState(),
            };
        }
        return this.desynchronize(snapshot, "observed-board-still-mismatched", null);
    }
    requireReconstruction(snapshot, reason) {
        this.status = "reconstruction-required";
        this.chess = null;
        this.history = [];
        this.reconstructionReason = reason;
        this.desyncReason = null;
        this.observedBoard = copyBoard(snapshot);
        const state = this.getState();
        if (state.status !== "reconstruction-required") {
            throw new Error("Invalid reconstruction state");
        }
        return { kind: "reconstruction-required", reason, state };
    }
    desynchronize(snapshot, reason, matches) {
        this.requireChess();
        this.status = "desynced";
        this.reconstructionReason = null;
        this.desyncReason = reason;
        this.observedBoard = copyBoard(snapshot);
        const state = this.getState();
        if (state.status !== "desynced")
            throw new Error("Invalid desync state");
        return {
            kind: "desynchronized",
            candidateCount: matches,
            reason,
            state,
        };
    }
    trackingState() {
        const chess = this.requireChess();
        const history = this.history.map(copyMove);
        return {
            status: "tracking",
            fen: chess.fen(),
            turn: chess.turn() === "w" ? "white" : "black",
            moveCount: history.length,
            historyLength: history.length,
            fullmoveNumber: chess.moveNumber(),
            lastMove: history.at(-1) ?? null,
            history,
            ...readChessRuleStatus(chess),
        };
    }
    requireChess() {
        if (this.chess === null)
            throw new Error("Chess state is unavailable");
        return this.chess;
    }
}
//# sourceMappingURL=ChessGameState.js.map