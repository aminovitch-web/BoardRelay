import type {
  AppMode,
  EngineAnalysisResult,
  EngineStatus,
} from "./engineTypes.js";

function scoreLines(result: EngineAnalysisResult): readonly string[] {
  if (result.score === null) {
    return [
      "scoreCp: unavailable",
      "scoreMate: unavailable",
    ];
  }
  return result.score.type === "cp"
    ? [
        `scoreCp: ${result.score.cp ?? "unavailable"}`,
        "scoreMate: unavailable",
      ]
    : [
        "scoreCp: unavailable",
        `scoreMate: ${result.score.mate ?? "unavailable"}`,
      ];
}

export function formatEngineStatus(status: EngineStatus): string {
  return [
    "Stockfish status",
    `status: ${status}`,
  ].join("\n");
}

export function formatEngineModeBlocked(
  mode: AppMode,
  reason: string,
): string {
  return [
    "Stockfish analysis blocked",
    `mode: ${mode}`,
    `reason: ${reason}`,
  ].join("\n");
}

export function formatEngineResult(result: EngineAnalysisResult): string {
  return [
    "Stockfish analysis",
    `status: ${result.status}`,
    `analysisId: ${result.analysisId}`,
    `positionId: ${result.positionId}`,
    `fen: ${result.fen}`,
    `depth: ${result.depth}`,
    ...scoreLines(result),
    `pv: ${result.pv.length === 0 ? "unavailable" : result.pv.join(" ")}`,
    `bestmove: ${result.bestmove ?? "unavailable"}`,
    `ponder: ${result.ponder ?? "unavailable"}`,
  ].join("\n");
}

function describeError(error: unknown): {
  readonly message: string;
  readonly stack: string | null;
} {
  if (error instanceof Error) {
    return {
      message: error.message,
      stack: error.stack ?? null,
    };
  }
  return {
    message: String(error),
    stack: null,
  };
}

export function formatEngineError(
  phase: string,
  error: unknown,
  context: {
    readonly analysisId: string | null;
    readonly positionId: string | null;
    readonly controllerStatus: EngineStatus | "unavailable";
    readonly overlayStatus: string;
  },
): string {
  const described = describeError(error);
  return [
    "Stockfish engine error",
    `phase: ${phase}`,
    `message: ${described.message}`,
    `stack: ${described.stack ?? "unavailable"}`,
    `analysisId: ${context.analysisId ?? "unavailable"}`,
    `positionId: ${context.positionId ?? "unavailable"}`,
    `controllerStatus: ${context.controllerStatus}`,
    `overlayStatus: ${context.overlayStatus}`,
  ].join("\n");
}
