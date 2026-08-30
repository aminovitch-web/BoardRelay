import { Chess } from "./chessJs.js";
import type { ChessReconstructionCandidate } from "./ChessHistoryReconstructor.js";
import type { CommittedChessMove } from "./chessTypes.js";
import type { BoardSnapshot, Color } from "../game/types.js";
export type ChessTrackingStatus = "idle" | "tracking" | "reconstruction-required" | "desynced";
export type ChessReconstructionReason = "non-initial-board-without-history" | "initialization-discontinuity";
export type ChessDesyncReason = "no-legal-transition-matches-observed-board" | "multiple-legal-transitions-match-observed-board" | "observed-board-still-mismatched" | "authoritative-game-already-over";
export interface ChessObservationContext {
    readonly domTransition?: "full-resync";
    readonly sessionTransition?: "first-concrete-game-id";
}
export interface IdleChessState {
    readonly status: "idle";
    readonly fen: null;
}
export interface ChessRuleStatus {
    readonly isCheck: boolean;
    readonly isCheckmate: boolean;
    readonly isStalemate: boolean;
    readonly isGameOver: boolean;
    readonly isDraw: boolean;
    readonly isDrawByFiftyMoves: boolean;
    readonly isInsufficientMaterial: boolean;
    readonly isThreefoldRepetition: boolean;
}
export interface TrackingChessState extends ChessRuleStatus {
    readonly status: "tracking";
    readonly fen: string;
    readonly turn: Color;
    readonly moveCount: number;
    readonly historyLength: number;
    readonly fullmoveNumber: number;
    readonly lastMove: CommittedChessMove | null;
    readonly history: readonly CommittedChessMove[];
}
export interface ReconstructionRequiredChessState {
    readonly status: "reconstruction-required";
    readonly fen: null;
    readonly lastTrustedFen: null;
    readonly reason: ChessReconstructionReason;
    readonly observedBoard: BoardSnapshot;
}
export interface DesyncedChessState {
    readonly status: "desynced";
    readonly fen: null;
    readonly lastTrustedFen: string;
    readonly historyLength: number;
    readonly lastMove: CommittedChessMove | null;
    readonly history: readonly CommittedChessMove[];
    readonly reason: ChessDesyncReason;
    readonly observedBoard: BoardSnapshot;
}
export type ChessState = IdleChessState | TrackingChessState | ReconstructionRequiredChessState | DesyncedChessState;
export type ChessReconstructionAdoptionResult = {
    readonly kind: "reconstructed";
    readonly state: TrackingChessState;
} | {
    readonly kind: "rejected";
    readonly reason: "tracker-not-awaiting-reconstruction" | "observed-board-mismatch" | "candidate-incoherent";
};
export type ChessObservationResult = {
    readonly kind: "initialized";
    readonly state: TrackingChessState;
} | {
    readonly kind: "unchanged";
    readonly state: TrackingChessState;
} | {
    readonly kind: "move-committed";
    readonly candidateCount: 1;
    readonly move: CommittedChessMove;
    readonly state: TrackingChessState;
} | {
    readonly kind: "reconstruction-required";
    readonly reason: ChessReconstructionReason;
    readonly state: ReconstructionRequiredChessState;
} | {
    readonly kind: "desynchronized";
    readonly candidateCount: number | null;
    readonly reason: ChessDesyncReason;
    readonly state: DesyncedChessState;
} | {
    readonly kind: "recovered";
    readonly reason: "observed-board-matches-last-trusted-state";
    readonly state: TrackingChessState;
};
export declare function readChessRuleStatus(chess: Chess): ChessRuleStatus;
export declare class ChessGameState {
    private status;
    private chess;
    private history;
    private reconstructionReason;
    private desyncReason;
    private observedBoard;
    getState(): ChessState;
    observe(snapshot: BoardSnapshot, context?: ChessObservationContext): ChessObservationResult;
    reset(): void;
    adoptReconstruction(candidate: ChessReconstructionCandidate, observedBoard: BoardSnapshot): ChessReconstructionAdoptionResult;
    private initialize;
    private track;
    private tryRecover;
    private requireReconstruction;
    private desynchronize;
    private trackingState;
    private requireChess;
}
