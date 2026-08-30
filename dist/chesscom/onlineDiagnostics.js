const COLORS = ["white", "black"];
const PIECE_DISPLAY = [
    { type: "king", code: "K" },
    { type: "queen", code: "Q" },
    { type: "rook", code: "R" },
    { type: "bishop", code: "B" },
    { type: "knight", code: "N" },
    { type: "pawn", code: "P" },
];
const CAPTURABLE_ORDER = ["pawn", "knight", "bishop", "rook", "queen"];
const INITIAL_COUNTS = {
    pawn: 8,
    knight: 2,
    bishop: 2,
    rook: 2,
    queen: 1,
};
export function countBoardPieces(snapshot) {
    let white = 0;
    let black = 0;
    for (const piece of snapshot.pieces) {
        if (piece.color === "white")
            white++;
        else
            black++;
    }
    return { white, black, total: white + black };
}
function countLine(counts) {
    return `white=${counts.white} black=${counts.black} total=${counts.total}`;
}
function pieceSquares(snapshot, color, type) {
    const squares = snapshot.pieces
        .filter((piece) => piece.color === color && piece.type === type)
        .map((piece) => piece.square)
        .sort((left, right) => left.localeCompare(right));
    return squares.length === 0 ? "-" : squares.join(",");
}
export function formatSnapshotDiagnostics(snapshot) {
    const counts = countBoardPieces(snapshot);
    const lines = [
        "Snapshot synchronized",
        `total: ${counts.total}`,
        `white: ${counts.white}`,
        `black: ${counts.black}`,
    ];
    for (const color of COLORS) {
        lines.push(`${color} pieces:`);
        for (const display of PIECE_DISPLAY) {
            lines.push(`${display.code}: ${pieceSquares(snapshot, color, display.type)}`);
        }
    }
    return lines.join("\n");
}
function comparePieceStates(left, right) {
    return left.square.localeCompare(right.square)
        || left.color.localeCompare(right.color)
        || left.type.localeCompare(right.type);
}
function formatPiece(piece) {
    return `${piece.color} ${piece.type} ${piece.square}`;
}
function formatPieces(pieces) {
    if (pieces.length === 0)
        return "none";
    return [...pieces].sort(comparePieceStates).map(formatPiece).join(", ");
}
export function formatDiffDiagnostics(previous, current, diff) {
    let removed = "none";
    let moved = "unavailable";
    let added = "none";
    let classification = diff.kind;
    if (diff.kind === "move") {
        moved = `${diff.color} ${diff.piece} ${diff.from} -> ${diff.to}`;
    }
    else if (diff.kind === "capture") {
        removed = `${diff.captured.color} ${diff.captured.piece} ${diff.captured.square}`;
        moved = `${diff.color} ${diff.piece} ${diff.from} -> ${diff.to}`;
    }
    else {
        removed = formatPieces(diff.removed);
        added = formatPieces(diff.added);
        classification = `resync (${diff.reason})`;
    }
    return [
        "Board diff",
        `Previous: ${countLine(countBoardPieces(previous))}`,
        `Current: ${countLine(countBoardPieces(current))}`,
        `Removed: ${removed}`,
        `Moved: ${moved}`,
        `Added: ${added}`,
        `Classification: ${classification}`,
    ].join("\n");
}
export function formatMoveDiagnostics(event, current) {
    const pieces = countLine(countBoardPieces(current));
    if (event.kind === "move") {
        return `Move detected: ${event.from} -> ${event.to}; pieces: ${pieces}`;
    }
    return `Capture detected: ${event.from}x${event.to}; captured: ${event.captured.color} ${event.captured.piece}; pieces: ${pieces}`;
}
function inventoryKey(color, piece) {
    return `${color}:${piece}`;
}
function sortCapturedCounts(counts) {
    return [...counts].sort((left, right) => (COLORS.indexOf(left.color) - COLORS.indexOf(right.color)
        || CAPTURABLE_ORDER.indexOf(left.piece) - CAPTURABLE_ORDER.indexOf(right.piece)));
}
function missingFromBoard(snapshot) {
    const kings = { white: 0, black: 0 };
    const present = new Map();
    for (const piece of snapshot.pieces) {
        if (piece.type === "king") {
            kings[piece.color]++;
            continue;
        }
        const type = piece.type;
        const key = inventoryKey(piece.color, type);
        present.set(key, (present.get(key) ?? 0) + 1);
    }
    if (kings.white !== 1 || kings.black !== 1)
        return null;
    const missing = [];
    for (const color of COLORS) {
        for (const piece of CAPTURABLE_ORDER) {
            const count = present.get(inventoryKey(color, piece)) ?? 0;
            const initial = INITIAL_COUNTS[piece];
            if (count > initial)
                return null;
            if (count < initial)
                missing.push({ color, piece, count: initial - count });
        }
    }
    return missing;
}
function aggregateCapturedDom(snapshot) {
    const totals = new Map();
    for (const group of snapshot.groups) {
        for (const entry of group.pieces) {
            const key = inventoryKey(entry.color, entry.piece);
            const existing = totals.get(key);
            totals.set(key, {
                color: entry.color,
                piece: entry.piece,
                count: (existing?.count ?? 0) + entry.count,
            });
        }
    }
    return sortCapturedCounts([...totals.values()]);
}
function sameCapturedCounts(left, right) {
    return left.length === right.length && left.every((entry, index) => {
        const other = right[index];
        return other !== undefined
            && entry.color === other.color
            && entry.piece === other.piece
            && entry.count === other.count;
    });
}
function hasCombinedInventoryExcess(boardMissing, capturedDom) {
    const missingByPiece = new Map(boardMissing.map((entry) => [inventoryKey(entry.color, entry.piece), entry.count]));
    return capturedDom.some((entry) => (entry.count > (missingByPiece.get(inventoryKey(entry.color, entry.piece)) ?? 0)));
}
export function compareCapturedPieces(board, captured) {
    if (captured.groups.length === 0) {
        return { kind: "unavailable", reason: "captured-pieces-not-found" };
    }
    if (captured.groups.length !== 2) {
        return { kind: "unavailable", reason: "captured-pieces-incomplete" };
    }
    const boardMissing = missingFromBoard(board);
    if (boardMissing === null) {
        return { kind: "unavailable", reason: "non-standard-inventory" };
    }
    const capturedDom = aggregateCapturedDom(captured);
    if (hasCombinedInventoryExcess(boardMissing, capturedDom)) {
        return { kind: "unavailable", reason: "non-standard-inventory" };
    }
    const scores = captured.groups
        .map((group) => group.score)
        .filter((score) => score !== null);
    const comparable = { boardMissing, capturedDom, scores };
    return sameCapturedCounts(boardMissing, capturedDom)
        ? { kind: "match", ...comparable }
        : { kind: "mismatch", boardCounts: countBoardPieces(board), ...comparable };
}
function formatCapturedCounts(counts) {
    if (counts.length === 0)
        return "none";
    return counts.map((entry) => `${entry.color} ${entry.piece}=${entry.count}`).join(", ");
}
function formatScores(scores) {
    if (scores.length === 0)
        return "unavailable";
    return scores.map((score) => score > 0 ? `+${score}` : String(score)).join(", ");
}
export function formatStateMismatch(result) {
    return [
        "State mismatch",
        `board snapshot: ${countLine(result.boardCounts)}`,
        `missing from board: ${formatCapturedCounts(result.boardMissing)}`,
        `captured-pieces DOM: ${formatCapturedCounts(result.capturedDom)}`,
        `scores: ${formatScores(result.scores)}`,
        "reason: captured-pieces and board snapshot disagree at snapshot time (secondary signal; DOM may lag)",
    ].join("\n");
}
//# sourceMappingURL=onlineDiagnostics.js.map