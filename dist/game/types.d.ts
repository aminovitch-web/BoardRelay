export type Color = "white" | "black";
export type PieceType = "pawn" | "knight" | "bishop" | "rook" | "queen" | "king";
export type File = "a" | "b" | "c" | "d" | "e" | "f" | "g" | "h";
export type Rank = "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8";
export type Square = `${File}${Rank}`;
export interface PieceState {
    readonly color: Color;
    readonly type: PieceType;
    readonly square: Square;
}
export interface BoardSnapshot {
    readonly pieces: readonly PieceState[];
    readonly timestamp: number;
}
export interface MoveEvent {
    readonly kind: "move";
    readonly color: Color;
    readonly piece: PieceType;
    readonly from: Square;
    readonly to: Square;
}
export interface CaptureEvent {
    readonly kind: "capture";
    readonly color: Color;
    readonly piece: PieceType;
    readonly from: Square;
    readonly to: Square;
    readonly captured: {
        readonly color: Color;
        readonly piece: PieceType;
        readonly square: Square;
    };
}
export type LogicalMoveEvent = MoveEvent | CaptureEvent;
