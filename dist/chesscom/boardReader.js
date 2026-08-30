import { createBoardSnapshot } from "../game/boardSnapshot.js";
import { CLASS_NAMES, SELECTORS } from "./selectors.js";
import { parseSquareFromClassList } from "./squareParser.js";
const PIECE_CODES = CLASS_NAMES.PIECES;
export function parsePieceClass(classes) {
    const matches = [];
    for (const className of classes) {
        if (!Object.hasOwn(PIECE_CODES, className))
            continue;
        const piece = PIECE_CODES[className];
        if (piece !== undefined)
            matches.push(piece);
    }
    const match = matches[0];
    return matches.length === 1 && match !== undefined ? { ...match } : null;
}
export function readBoardSnapshot(root, timestamp = Date.now()) {
    const elements = Array.from(root.querySelectorAll(SELECTORS.PIECE));
    if (elements.length === 0)
        return { kind: "not-ready", reason: "no-pieces" };
    const pieces = [];
    const occupiedSquares = new Set();
    for (const element of elements) {
        const classes = Array.from(element.classList);
        if (classes.includes(CLASS_NAMES.DRAGGING)) {
            return { kind: "not-ready", reason: "dragging" };
        }
        const piece = parsePieceClass(classes);
        if (piece === null)
            return { kind: "not-ready", reason: "invalid-piece" };
        const square = parseSquareFromClassList(classes);
        if (square === null)
            return { kind: "not-ready", reason: "missing-square" };
        if (occupiedSquares.has(square)) {
            return { kind: "not-ready", reason: "duplicate-square" };
        }
        occupiedSquares.add(square);
        pieces.push({ ...piece, square });
    }
    return {
        kind: "success",
        snapshot: createBoardSnapshot(pieces, timestamp),
    };
}
//# sourceMappingURL=boardReader.js.map