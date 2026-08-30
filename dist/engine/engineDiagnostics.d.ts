import type { AppMode, EngineAnalysisResult, EngineStatus } from "./engineTypes.js";
export declare function formatEngineStatus(status: EngineStatus): string;
export declare function formatEngineModeBlocked(mode: AppMode, reason: string): string;
export declare function formatEngineResult(result: EngineAnalysisResult): string;
export declare function formatEngineError(phase: string, error: unknown, context: {
    readonly analysisId: string | null;
    readonly positionId: string | null;
    readonly controllerStatus: EngineStatus | "unavailable";
    readonly overlayStatus: string;
}): string;
