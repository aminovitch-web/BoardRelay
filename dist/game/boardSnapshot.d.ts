import type { BoardSnapshot, PieceState } from "./types.js";
export declare function copyPieceState(piece: PieceState): PieceState;
export declare function createBoardSnapshot(pieces: readonly PieceState[], timestamp: number): BoardSnapshot;
export declare function sameBoardPosition(left: BoardSnapshot, right: BoardSnapshot): boolean;
