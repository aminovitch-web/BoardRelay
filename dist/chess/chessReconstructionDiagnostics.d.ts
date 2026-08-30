import type { ChessReconstructionCandidate } from "./ChessHistoryReconstructor.js";
import type { ChessHistoryReconstructionResult } from "./ChessHistoryReconstructor.js";
import type { MoveHistorySnapshot } from "./moveHistoryTypes.js";
export declare function formatMoveHistorySnapshotDiagnostics(snapshot: MoveHistorySnapshot): string;
export declare function formatMoveHistoryDomBlockerDiagnostic(): string;
export declare function formatChessHistoryReconstructionDiagnostics(result: ChessHistoryReconstructionResult): string;
export declare function formatChessHistoryReconstructionAttempt(context: {
    readonly gameId: string | null;
    readonly sessionEpoch: number;
    readonly historyRevision: number;
    readonly boardRevision: number;
    readonly historyPlies: number;
    readonly boardPieces: number;
}): string;
export declare function formatChessHistoryReconstructionSucceeded(candidate: ChessReconstructionCandidate): string;
