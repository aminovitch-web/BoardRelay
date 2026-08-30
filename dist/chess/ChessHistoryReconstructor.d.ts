import { Chess } from "./chessJs.js";
import type { CommittedChessMove } from "./chessTypes.js";
import type { MoveHistorySnapshot } from "./moveHistoryTypes.js";
import type { BoardSnapshot, Color } from "../game/types.js";
export type ChessHistoryReconstructionDeferredReason = "history-empty" | "history-incomplete" | "history-hydrating" | "history-unavailable";
export type ChessHistoryReconstructionRejectedReason = "history-malformed" | "history-game-context-mismatch" | "history-sequence-invalid" | "malformed-history-move" | "illegal-history-move" | "history-board-revision-mismatch" | "history-board-mismatch";
export interface ChessHistoryReconstructionRequest {
    readonly history: MoveHistorySnapshot;
    readonly observedBoard: BoardSnapshot;
    readonly expectedGameId: string | null;
    readonly expectedSessionEpoch: number;
    readonly boardRevision: number;
}
export interface ChessReconstructionCandidate {
    readonly chess: Chess;
    readonly history: readonly CommittedChessMove[];
    readonly historyLength: number;
    readonly fen: string;
    readonly turn: Color;
    readonly gameId: string | null;
    readonly sessionEpoch: number;
    readonly historyRevision: number;
    readonly boardRevision: number;
}
export type ChessHistoryReconstructionResult = {
    readonly kind: "candidate-ready";
    readonly candidate: ChessReconstructionCandidate;
} | {
    readonly kind: "deferred";
    readonly reason: ChessHistoryReconstructionDeferredReason;
} | {
    readonly kind: "rejected";
    readonly reason: ChessHistoryReconstructionRejectedReason;
    readonly failingPlyIndex?: number;
};
export declare function reconstructChessHistory(request: ChessHistoryReconstructionRequest): ChessHistoryReconstructionResult;
