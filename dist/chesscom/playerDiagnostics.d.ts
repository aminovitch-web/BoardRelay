import type { BoardSnapshot, Color } from "../game/types.js";
import type { ClockSnapshot } from "./clockReader.js";
import type { AuthenticatedIdentity, PlayerContext, PlayerContextMismatch, PlayerContextUnavailableReason } from "./playerContextReader.js";
export type PerspectiveUnavailableReason = PlayerContextUnavailableReason | "player-context-mismatch" | "local-player-color-unavailable" | "opponent-player-color-unavailable" | "player-colors-not-opposite" | "non-standard-board-piece-count";
export type ClockContext = {
    readonly kind: "available";
    readonly localColor: Color;
    readonly localTime: string | null;
    readonly opponentColor: Color;
    readonly opponentTime: string | null;
} | {
    readonly kind: "unavailable";
    readonly reason: PerspectiveUnavailableReason;
    readonly localColor: null;
    readonly localTime: null;
    readonly opponentColor: null;
    readonly opponentTime: null;
};
export type RelativePieceContext = {
    readonly kind: "available";
    readonly whitePieces: number;
    readonly blackPieces: number;
    readonly localColor: Color;
    readonly localPieces: number;
    readonly localMissing: number;
    readonly opponentColor: Color;
    readonly opponentPieces: number;
    readonly opponentMissing: number;
} | {
    readonly kind: "unavailable";
    readonly reason: PerspectiveUnavailableReason;
    readonly whitePieces: number;
    readonly blackPieces: number;
    readonly localColor: null;
    readonly localPieces: null;
    readonly localMissing: null;
    readonly opponentColor: null;
    readonly opponentPieces: null;
    readonly opponentMissing: null;
};
export type GameStateSummary = {
    readonly kind: "available";
    readonly localUsername: string | null;
    readonly localColor: Color;
    readonly localTime: string | null;
    readonly localPieces: number;
    readonly localMissing: number;
    readonly opponentUsername: string | null;
    readonly opponentColor: Color;
    readonly opponentTime: string | null;
    readonly opponentPieces: number;
    readonly opponentMissing: number;
    readonly whitePieces: number;
    readonly blackPieces: number;
} | {
    readonly kind: "unavailable";
    readonly reason: PerspectiveUnavailableReason;
    readonly whitePieces: number;
    readonly blackPieces: number;
};
export declare function deriveClockContext(clocks: ClockSnapshot, players: PlayerContext): ClockContext;
export declare function deriveRelativePieceContext(snapshot: BoardSnapshot, players: PlayerContext): RelativePieceContext;
export declare function deriveGameStateSummary(snapshot: BoardSnapshot, clocks: ClockSnapshot, players: PlayerContext): GameStateSummary;
export declare function formatAuthenticatedIdentity(identity: AuthenticatedIdentity): string;
export declare function formatPlayerContext(context: PlayerContext): string;
export declare function formatPlayerContextMismatch(mismatch: PlayerContextMismatch): string;
export declare function formatClockContext(context: ClockContext): string;
export declare function formatGameStateSummary(summary: GameStateSummary): string;
