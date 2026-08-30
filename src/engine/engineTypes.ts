/**
 * BoardRelay Engine Layer – Type definitions.
 *
 * These types represent the authoritative engine analysis result produced by
 * StockfishController. They are intentionally decoupled from raw UCI strings.
 */

// ---------------------------------------------------------------------------
// Application mode
// ---------------------------------------------------------------------------

/**
 * HUMAN_LIVE: a human plays live – engine must NOT provide move recommendations.
 * BOT / TRAINING / ANALYSIS / POST_GAME: engine analysis is allowed.
 */
export type AppMode =
  | "HUMAN_LIVE"
  | "BOT"
  | "TRAINING"
  | "ANALYSIS"
  | "POST_GAME";

export const APP_MODES: readonly AppMode[] = [
  "HUMAN_LIVE",
  "BOT",
  "TRAINING",
  "ANALYSIS",
  "POST_GAME",
];

// ---------------------------------------------------------------------------
// Engine controller state machine
// ---------------------------------------------------------------------------

export type EngineStatus =
  | "idle"
  | "starting"
  | "waiting-uciok"
  | "waiting-readyok"
  | "ready"
  | "analyzing"
  | "error"
  | "disposed";

// ---------------------------------------------------------------------------
// Analysis result
// ---------------------------------------------------------------------------

export type ScoreType = "cp" | "mate";

export interface EngineScore {
  readonly type: ScoreType;
  /** Centipawn value (from engine's perspective) – present when type === "cp". */
  readonly cp?: number;
  /** Mate-in value (negative = being mated) – present when type === "mate". */
  readonly mate?: number;
}

/** A partial UCI info line accumulated during search. */
export interface EngineInfoLine {
  readonly depth?: number;
  readonly score?: EngineScore;
  /** Principal variation as UCI move list (e.g. ["e2e4", "e7e5"]). */
  readonly pv?: readonly string[];
}

export type AnalysisStatus = "partial" | "completed" | "invalidated";

export interface EngineAnalysisResult {
  readonly analysisId: string;
  readonly positionId: string;
  readonly fen: string;
  readonly status: AnalysisStatus;
  /** Best depth seen so far. */
  readonly depth: number;
  readonly score: EngineScore | null;
  readonly pv: readonly string[];
  readonly bestmove: string | null;
  readonly ponder: string | null;
}

// ---------------------------------------------------------------------------
// Engine analysis configuration
// ---------------------------------------------------------------------------

export interface EngineAnalysisConfig {
  /** Analysis budget in milliseconds (movetime). */
  readonly movetime: number;
}

export const DEFAULT_ENGINE_CONFIG: EngineAnalysisConfig = {
  movetime: 500,
};

// ---------------------------------------------------------------------------
// Worker transport abstraction (enables fake workers in unit tests)
// ---------------------------------------------------------------------------

export interface WorkerTransport {
  postMessage(msg: string): void;
  onmessage: ((line: string) => void) | null;
  onerror: ((err: unknown) => void) | null;
  terminate(): void;
}

export type WorkerTransportFactory = () => WorkerTransport;

export interface EngineControllerPort {
  getStatus(): EngineStatus;
  start(): void;
  analyze(fen: string): void;
  stop(): void;
  dispose(): void;
}

export interface EngineLifecycleCallbacks {
  onResult(result: EngineAnalysisResult): void;
  onError(error: unknown): void;
  onStatusChange?(status: EngineStatus): void;
}

export type EngineControllerFactory = (
  callbacks: EngineLifecycleCallbacks,
) => EngineControllerPort;
