import type { ChessObservationResult, TrackingChessState } from "./ChessGameState.js";
import type { Color } from "../game/types.js";
export interface ChessDiagnostic {
    readonly level: "debug" | "info" | "warn";
    readonly message: string;
}
export declare function formatChessObservationDiagnostics(result: ChessObservationResult): readonly ChessDiagnostic[];
export declare function formatChessStateDiagnostics(state: TrackingChessState): string;
export declare function formatChessTurnMismatch(chessTurn: Color, domTurn: Color): string;
