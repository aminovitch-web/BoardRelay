import type { ChessTrackingStatus } from "../chess/ChessGameState.js";
import type { AnalysisStatus, AppMode, EngineStatus } from "../engine/engineTypes.js";
import type { Logger } from "../diagnostics/logger.js";
import type { Color } from "../game/types.js";

export type OverlayConnectionStatus = "WAITING" | "CONNECTED" | "ERROR";
export type OverlayReconstructionStatus =
  | "idle"
  | "waiting-history"
  | "reconstructing"
  | "succeeded"
  | "unavailable";
export type OverlayEngineStatus =
  | "blocked"
  | "starting"
  | "waiting-uciok"
  | "waiting-readyok"
  | "ready"
  | "analyzing"
  | "error";

export interface OverlayGameState {
  readonly detected: boolean;
  readonly gameId: string | null;
}

export interface OverlayClockState {
  readonly localTime: string | null;
  readonly opponentTime: string | null;
}

export interface OverlayChessState {
  readonly status: ChessTrackingStatus;
  readonly historyLength: number | null;
  readonly fen: string | null;
}

export interface OverlayEngineState {
  readonly status: OverlayEngineStatus;
  readonly modeBlocked: boolean;
  readonly analysisStatus: AnalysisStatus | null;
  readonly analysisId: string | null;
  readonly positionId: string | null;
  readonly depth: number | null;
  readonly scoreCp: number | null;
  readonly scoreMate: number | null;
  readonly bestmove: string | null;
  readonly pv: readonly string[];
  readonly blockedReason: string | null;
}

export interface BoardRelayOverlayViewModel {
  connection: OverlayConnectionStatus;
  mode: AppMode;
  game: OverlayGameState;
  localColor: Color | null;
  turn: Color | null;
  clocks: OverlayClockState;
  chess: OverlayChessState;
  reconstruction: OverlayReconstructionStatus;
  engine: OverlayEngineState;
}

export interface BoardRelayOverlayController {
  update(viewModel: BoardRelayOverlayViewModel): void;
  dispose(): void;
}

export interface BoardRelayOverlayControllerOptions {
  onModeChange?(mode: AppMode): AppMode | null | void;
}

export type BoardRelayOverlayControllerFactory = (
  root: ParentNode & Node,
  logger: Logger,
  options?: BoardRelayOverlayControllerOptions,
) => BoardRelayOverlayController;

export function mapEngineStatus(status: EngineStatus): OverlayEngineStatus {
  if (status === "idle" || status === "disposed") return "ready";
  return status;
}

export function createInitialBoardRelayOverlayViewModel(
  mode: AppMode,
): BoardRelayOverlayViewModel {
  return {
    connection: "WAITING",
    mode,
    game: { detected: false, gameId: null },
    localColor: null,
    turn: null,
    clocks: { localTime: null, opponentTime: null },
    chess: {
      status: "idle",
      historyLength: null,
      fen: null,
    },
    reconstruction: "unavailable",
    engine: {
      status: "ready",
      modeBlocked: false,
      analysisStatus: null,
      analysisId: null,
      positionId: null,
      depth: null,
      scoreCp: null,
      scoreMate: null,
      bestmove: null,
      pv: [],
      blockedReason: null,
    },
  };
}
