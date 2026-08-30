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
import type { EngineInfoLine } from "./engineTypes.js";
export type UciLineKind = "uciok" | "readyok" | "info" | "bestmove" | "unknown";
export interface UciOkLine {
    readonly kind: "uciok";
}
export interface ReadyOkLine {
    readonly kind: "readyok";
}
export interface UciInfoLine {
    readonly kind: "info";
    readonly info: EngineInfoLine;
}
export interface UciBestmoveLine {
    readonly kind: "bestmove";
    readonly bestmove: string;
    readonly ponder: string | null;
}
export interface UciUnknownLine {
    readonly kind: "unknown";
    readonly raw: string;
}
export type ParsedUciLine = UciOkLine | ReadyOkLine | UciInfoLine | UciBestmoveLine | UciUnknownLine;
/**
 * Parses a single raw UCI output line.
 * Never throws; malformed input returns { kind: "unknown" }.
 */
export declare function parseUciLine(raw: string): ParsedUciLine;
