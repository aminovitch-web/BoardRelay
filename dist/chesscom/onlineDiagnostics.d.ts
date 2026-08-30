import type { CapturedPieceCount, CapturedPiecesSnapshot } from "./capturedPiecesReader.js";
import type { BoardDiffResult } from "../game/diffBoardSnapshots.js";
import type { BoardSnapshot, LogicalMoveEvent } from "../game/types.js";
export interface BoardPieceCounts {
    readonly white: number;
    readonly black: number;
    readonly total: number;
}
interface ComparableCrossCheck {
    readonly boardMissing: readonly CapturedPieceCount[];
    readonly capturedDom: readonly CapturedPieceCount[];
    readonly scores: readonly number[];
}
export type CapturedPiecesCrossCheck = ({
    readonly kind: "match";
} & ComparableCrossCheck) | ({
    readonly kind: "mismatch";
} & ComparableCrossCheck & {
    readonly boardCounts: BoardPieceCounts;
}) | {
    readonly kind: "unavailable";
    readonly reason: "captured-pieces-not-found" | "captured-pieces-incomplete" | "non-standard-inventory";
};
export type CapturedPiecesMismatch = Extract<CapturedPiecesCrossCheck, {
    readonly kind: "mismatch";
}>;
export declare function countBoardPieces(snapshot: BoardSnapshot): BoardPieceCounts;
export declare function formatSnapshotDiagnostics(snapshot: BoardSnapshot): string;
export declare function formatDiffDiagnostics(previous: BoardSnapshot, current: BoardSnapshot, diff: Exclude<BoardDiffResult, {
    readonly kind: "none";
}>): string;
export declare function formatMoveDiagnostics(event: LogicalMoveEvent, current: BoardSnapshot): string;
export declare function compareCapturedPieces(board: BoardSnapshot, captured: CapturedPiecesSnapshot): CapturedPiecesCrossCheck;
export declare function formatStateMismatch(result: CapturedPiecesMismatch): string;
export {};
