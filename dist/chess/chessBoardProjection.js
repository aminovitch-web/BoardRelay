import { createBoardSnapshot } from "../game/boardSnapshot.js";
const COLORS = {
    w: "white",
    b: "black",
};
const PIECE_TYPES = {
    p: "pawn",
    n: "knight",
    b: "bishop",
    r: "rook",
    q: "queen",
    k: "king",
};
export function projectChessBoard(chess, timestamp) {
    const pieces = [];
    for (const rank of chess.board()) {
        for (const piece of rank) {
            if (piece === null)
                continue;
            pieces.push({
                color: COLORS[piece.color],
                type: PIECE_TYPES[piece.type],
                square: piece.square,
            });
        }
    }
    return createBoardSnapshot(pieces, timestamp);
}
//# sourceMappingURL=chessBoardProjection.js.map