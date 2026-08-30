import type { Color, PieceType, Square } from "../game/types.js";
export interface ChessRookMove {
    readonly from: Square;
    readonly to: Square;
}
export interface CommittedChessMove {
    readonly color: Color;
    readonly from: Square;
    readonly to: Square;
    readonly piece: PieceType;
    readonly captured?: PieceType;
    readonly capturedSquare?: Square;
    readonly promotion?: PieceType;
    readonly rookMove?: ChessRookMove;
    readonly san: string;
    readonly uci: string;
    readonly fenBefore: string;
    readonly fenAfter: string;
    readonly isCapture: boolean;
    readonly isEnPassant: boolean;
    readonly isPromotion: boolean;
    readonly isKingsideCastle: boolean;
    readonly isQueensideCastle: boolean;
}
