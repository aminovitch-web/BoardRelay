import { SELECTORS } from "./selectors.js";
const CAPTURED_CLASS = /^(?:captured-pieces-)?([wb])-(?:(\d+)-)?(pawn|knight|bishop|rook|queen)s?$/;
const PIECE_TYPES = new Set(["pawn", "knight", "bishop", "rook", "queen"]);
export function parseCapturedPieceClass(value) {
    const match = CAPTURED_CLASS.exec(value);
    if (match === null)
        return null;
    const colorCode = match[1];
    const count = match[2] === undefined ? 1 : Number.parseInt(match[2], 10);
    const piece = match[3];
    if (count < 1 || piece === undefined || !PIECE_TYPES.has(piece))
        return null;
    return {
        color: colorCode === "w" ? "white" : "black",
        piece,
        count,
    };
}
export function parseCapturedScore(value) {
    const normalized = value.trim();
    if (!/^[+-]?\d+$/.test(normalized))
        return null;
    return Number.parseInt(normalized, 10);
}
function readGroup(component) {
    const pieces = [];
    for (const entry of component.querySelectorAll(SELECTORS.CAPTURED_ENTRY)) {
        for (const className of entry.classList) {
            const parsed = parseCapturedPieceClass(className);
            if (parsed !== null)
                pieces.push(parsed);
        }
    }
    const scoreElement = component.querySelector(SELECTORS.CAPTURED_SCORE);
    const score = scoreElement?.textContent === null || scoreElement?.textContent === undefined
        ? null
        : parseCapturedScore(scoreElement.textContent);
    return { pieces, score };
}
export function readCapturedPieces(root, timestamp = Date.now()) {
    return {
        groups: Array.from(root.querySelectorAll(SELECTORS.CAPTURED), readGroup),
        timestamp,
    };
}
//# sourceMappingURL=capturedPiecesReader.js.map