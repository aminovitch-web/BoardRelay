function comparePieces(left, right) {
    return left.square.localeCompare(right.square)
        || left.color.localeCompare(right.color)
        || left.type.localeCompare(right.type);
}
export function copyPieceState(piece) {
    return {
        color: piece.color,
        type: piece.type,
        square: piece.square,
    };
}
export function createBoardSnapshot(pieces, timestamp) {
    const normalized = pieces.map(copyPieceState);
    const occupied = new Set();
    for (const piece of normalized) {
        if (occupied.has(piece.square)) {
            throw new Error(`Duplicate square in BoardSnapshot: ${piece.square}`);
        }
        occupied.add(piece.square);
    }
    return {
        pieces: normalized.sort(comparePieces),
        timestamp,
    };
}
export function sameBoardPosition(left, right) {
    if (left.pieces.length !== right.pieces.length)
        return false;
    const leftPieces = createBoardSnapshot(left.pieces, 0).pieces;
    const rightPieces = createBoardSnapshot(right.pieces, 0).pieces;
    return leftPieces.every((piece, index) => {
        const other = rightPieces[index];
        return other !== undefined
            && piece.color === other.color
            && piece.type === other.type
            && piece.square === other.square;
    });
}
//# sourceMappingURL=boardSnapshot.js.map