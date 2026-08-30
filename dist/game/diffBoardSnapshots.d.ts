import type { BoardSnapshot, CaptureEvent, MoveEvent, PieceState } from "./types.js";
export interface NoBoardChange {
    readonly kind: "none";
}
export interface ResyncBoardDiff {
    readonly kind: "resync";
    readonly reason: "ambiguous-transition" | "invalid-snapshot";
    readonly removed: readonly PieceState[];
    readonly added: readonly PieceState[];
}
export type BoardDiffResult = NoBoardChange | MoveEvent | CaptureEvent | ResyncBoardDiff;
export declare function diffBoardSnapshots(previous: BoardSnapshot, current: BoardSnapshot): BoardDiffResult;
