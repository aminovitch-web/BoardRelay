/**
 * BoardRelay Engine Layer – UCI Parser.
 *
 * Parses raw UCI output lines from Stockfish into structured data.
 *
 * Guarantees:
 * - Unknown / malformed lines never throw; they return null or are ignored.
 * - Parsed numbers are validated to be finite integers.
 * - Score cp / mate are kept separate with proper sign.
 */
// ---------------------------------------------------------------------------
// Token helpers
// ---------------------------------------------------------------------------
function tokenize(line) {
    return line.trim().split(/\s+/);
}
function parseFiniteInt(s) {
    if (s === undefined)
        return undefined;
    const n = Number(s);
    return Number.isFinite(n) && Number.isInteger(n) ? n : undefined;
}
// ---------------------------------------------------------------------------
// Parser
// ---------------------------------------------------------------------------
/**
 * Parses a single raw UCI output line.
 * Never throws; malformed input returns { kind: "unknown" }.
 */
export function parseUciLine(raw) {
    try {
        return parseUciLineUnsafe(raw);
    }
    catch {
        return { kind: "unknown", raw };
    }
}
function parseUciLineUnsafe(raw) {
    const trimmed = raw.trim();
    if (trimmed === "uciok") {
        return { kind: "uciok" };
    }
    if (trimmed === "readyok") {
        return { kind: "readyok" };
    }
    if (trimmed.startsWith("bestmove ")) {
        return parseBestmoveLine(trimmed);
    }
    if (trimmed === "info" || trimmed.startsWith("info ")) {
        return parseInfoLine(trimmed);
    }
    return { kind: "unknown", raw: trimmed };
}
function parseBestmoveLine(trimmed) {
    const tokens = tokenize(trimmed);
    // bestmove <move> [ponder <move>]
    const bestmove = tokens[1];
    if (bestmove === undefined || bestmove === "(none)") {
        return { kind: "unknown", raw: trimmed };
    }
    let ponder = null;
    const ponderIdx = tokens.indexOf("ponder");
    if (ponderIdx !== -1 && ponderIdx + 1 < tokens.length) {
        const p = tokens[ponderIdx + 1];
        if (p !== undefined && p !== "(none)") {
            ponder = p;
        }
    }
    return { kind: "bestmove", bestmove, ponder };
}
function parseInfoLine(trimmed) {
    const tokens = tokenize(trimmed);
    // tokens[0] === "info"
    let depth;
    let score;
    let pv;
    let i = 1;
    while (i < tokens.length) {
        const token = tokens[i];
        if (token === undefined) {
            i++;
            continue;
        }
        if (token === "depth") {
            depth = parseFiniteInt(tokens[i + 1]);
            i += 2;
            continue;
        }
        if (token === "score") {
            const scoreResult = parseScoreTokens(tokens, i + 1);
            if (scoreResult !== null) {
                score = scoreResult.score;
                i += scoreResult.consumed + 1;
            }
            else {
                i++;
            }
            continue;
        }
        if (token === "pv") {
            // PV runs to end of line
            pv = [];
            i++;
            while (i < tokens.length) {
                const move = tokens[i];
                if (move !== undefined)
                    pv.push(move);
                i++;
            }
            break;
        }
        // Skip multi-token known fields we don't use
        if (token === "multipv" || token === "seldepth" ||
            token === "nodes" || token === "nps" ||
            token === "time" || token === "tbhits" ||
            token === "hashfull" || token === "currmove" ||
            token === "currmovenumber") {
            i += 2; // token + value
            continue;
        }
        // Skip "wdl" which has 3 values
        if (token === "wdl") {
            i += 4;
            continue;
        }
        i++;
    }
    const info = {
        ...(depth !== undefined ? { depth } : {}),
        ...(score !== undefined ? { score } : {}),
        ...(pv !== undefined ? { pv } : {}),
    };
    return { kind: "info", info };
}
function parseScoreTokens(tokens, startIdx) {
    const typeToken = tokens[startIdx];
    const valueToken = tokens[startIdx + 1];
    if (typeToken === "cp") {
        const cp = parseFiniteInt(valueToken);
        if (cp === undefined)
            return null;
        // Skip optional "upperbound" / "lowerbound" modifier
        const extra = tokens[startIdx + 2];
        const consumed = (extra === "upperbound" || extra === "lowerbound") ? 3 : 2;
        return { score: { type: "cp", cp }, consumed };
    }
    if (typeToken === "mate") {
        const mate = parseFiniteInt(valueToken);
        if (mate === undefined)
            return null;
        const extra = tokens[startIdx + 2];
        const consumed = (extra === "upperbound" || extra === "lowerbound") ? 3 : 2;
        return { score: { type: "mate", mate }, consumed };
    }
    return null;
}
//# sourceMappingURL=uciParser.js.map