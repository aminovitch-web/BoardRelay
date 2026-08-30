import type { Color, PieceType } from "../game/types.js";
export type CapturablePieceType = Exclude<PieceType, "king">;
export interface CapturedPieceCount {
    readonly color: Color;
    readonly piece: CapturablePieceType;
    readonly count: number;
}
export interface CapturedPiecesGroup {
    readonly pieces: readonly CapturedPieceCount[];
    readonly score: number | null;
}
export interface CapturedPiecesSnapshot {
    readonly groups: readonly CapturedPiecesGroup[];
    readonly timestamp: number;
}
export declare function parseCapturedPieceClass(value: string): CapturedPieceCount | null;
export declare function parseCapturedScore(value: string): number | null;
export declare function readCapturedPieces(root: ParentNode, timestamp?: number): CapturedPiecesSnapshot;
