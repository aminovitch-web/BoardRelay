import type { BoardSnapshot, Color, PieceType } from "../game/types.js";
export interface ParsedPiece {
    readonly color: Color;
    readonly type: PieceType;
}
export type BoardNotReadyReason = "board-not-found" | "no-pieces" | "dragging" | "invalid-piece" | "missing-square" | "duplicate-square";
export type BoardReadResult = {
    readonly kind: "success";
    readonly snapshot: BoardSnapshot;
} | {
    readonly kind: "not-ready";
    readonly reason: BoardNotReadyReason;
};
export declare function parsePieceClass(classes: Iterable<string>): ParsedPiece | null;
export declare function readBoardSnapshot(root: ParentNode, timestamp?: number): BoardReadResult;
