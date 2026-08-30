import { Chess } from "./chessJs.js";
import type {
  ChessJsPieceSymbol,
  ChessJsSquare,
} from "./chessJs.js";
import { projectChessBoard } from "./chessBoardProjection.js";
import {
  findMatchingLegalTransition,
  type LegalTransitionMatch,
} from "./chessTransitionMatcher.js";
import type { ChessReconstructionCandidate } from "./ChessHistoryReconstructor.js";
import type { CommittedChessMove } from "./chessTypes.js";
import {
  createBoardSnapshot,
  sameBoardPosition,
} from "../game/boardSnapshot.js";
import type {
  BoardSnapshot,
  Color,
  PieceType,
} from "../game/types.js";

export type ChessTrackingStatus =
  | "idle"
  | "tracking"
  | "reconstruction-required"
  | "desynced";

export type ChessReconstructionReason =
  | "non-initial-board-without-history"
  | "initialization-discontinuity";

export type ChessDesyncReason =
  | "no-legal-transition-matches-observed-board"
  | "multiple-legal-transitions-match-observed-board"
  | "observed-board-still-mismatched"
  | "authoritative-game-already-over";

export interface ChessObservationContext {
  readonly domTransition?: "full-resync";
  readonly sessionTransition?: "first-concrete-game-id";
}

export interface IdleChessState {
  readonly status: "idle";
  readonly fen: null;
}

export interface ChessRuleStatus {
  readonly isCheck: boolean;
  readonly isCheckmate: boolean;
  readonly isStalemate: boolean;
  readonly isGameOver: boolean;
  readonly isDraw: boolean;
  readonly isDrawByFiftyMoves: boolean;
  readonly isInsufficientMaterial: boolean;
  readonly isThreefoldRepetition: boolean;
}

export interface TrackingChessState extends ChessRuleStatus {
  readonly status: "tracking";
  readonly fen: string;
  readonly turn: Color;
  readonly moveCount: number;
  readonly historyLength: number;
  readonly fullmoveNumber: number;
  readonly lastMove: CommittedChessMove | null;
  readonly history: readonly CommittedChessMove[];
}

export interface ReconstructionRequiredChessState {
  readonly status: "reconstruction-required";
  readonly fen: null;
  readonly lastTrustedFen: null;
  readonly reason: ChessReconstructionReason;
  readonly observedBoard: BoardSnapshot;
}

export interface DesyncedChessState {
  readonly status: "desynced";
  readonly fen: null;
  readonly lastTrustedFen: string;
  readonly historyLength: number;
  readonly lastMove: CommittedChessMove | null;
  readonly history: readonly CommittedChessMove[];
  readonly reason: ChessDesyncReason;
  readonly observedBoard: BoardSnapshot;
}

export type ChessState =
  | IdleChessState
  | TrackingChessState
  | ReconstructionRequiredChessState
  | DesyncedChessState;

export type ChessReconstructionAdoptionResult =
  | {
      readonly kind: "reconstructed";
      readonly state: TrackingChessState;
    }
  | {
      readonly kind: "rejected";
      readonly reason:
        | "tracker-not-awaiting-reconstruction"
        | "observed-board-mismatch"
        | "candidate-incoherent";
    };

export type ChessObservationResult =
  | { readonly kind: "initialized"; readonly state: TrackingChessState }
  | { readonly kind: "unchanged"; readonly state: TrackingChessState }
  | {
      readonly kind: "move-committed";
      readonly candidateCount: 1;
      readonly move: CommittedChessMove;
      readonly state: TrackingChessState;
    }
  | {
      readonly kind: "reconstruction-required";
      readonly reason: ChessReconstructionReason;
      readonly state: ReconstructionRequiredChessState;
    }
  | {
      readonly kind: "desynchronized";
      readonly candidateCount: number | null;
      readonly reason: ChessDesyncReason;
      readonly state: DesyncedChessState;
    }
  | {
      readonly kind: "recovered";
      readonly reason: "observed-board-matches-last-trusted-state";
      readonly state: TrackingChessState;
    };

function copyBoard(snapshot: BoardSnapshot): BoardSnapshot {
  return createBoardSnapshot(snapshot.pieces, snapshot.timestamp);
}

function copyMove(move: CommittedChessMove): CommittedChessMove {
  return {
    ...move,
    ...(move.rookMove === undefined ? {} : { rookMove: { ...move.rookMove } }),
  };
}

function promotionSymbol(piece: PieceType): ChessJsPieceSymbol {
  switch (piece) {
    case "queen": return "q";
    case "rook": return "r";
    case "bishop": return "b";
    case "knight": return "n";
    case "pawn":
    case "king":
      throw new Error(`Invalid promotion piece: ${piece}`);
  }
}

function candidateCount(match: LegalTransitionMatch): number {
  switch (match.kind) {
    case "unchanged": return 0;
    case "unique-match": return 1;
    case "no-match": return 0;
    case "ambiguous": return match.candidates.length;
  }
}

export function readChessRuleStatus(chess: Chess): ChessRuleStatus {
  return {
    isCheck: chess.inCheck(),
    isCheckmate: chess.isCheckmate(),
    isStalemate: chess.isStalemate(),
    isGameOver: chess.isGameOver(),
    isDraw: chess.isDraw(),
    isDrawByFiftyMoves: chess.isDrawByFiftyMoves(),
    isInsufficientMaterial: chess.isInsufficientMaterial(),
    isThreefoldRepetition: chess.isThreefoldRepetition(),
  };
}

export class ChessGameState {
  private status: ChessTrackingStatus = "idle";
  private chess: Chess | null = null;
  private history: CommittedChessMove[] = [];
  private reconstructionReason: ChessReconstructionReason | null = null;
  private desyncReason: ChessDesyncReason | null = null;
  private observedBoard: BoardSnapshot | null = null;

  getState(): ChessState {
    if (this.status === "idle") return { status: "idle", fen: null };
    if (this.status === "tracking") return this.trackingState();
    if (this.status === "reconstruction-required") {
      if (this.reconstructionReason === null || this.observedBoard === null) {
        throw new Error("Invalid reconstruction-required chess state");
      }
      return {
        status: "reconstruction-required",
        fen: null,
        lastTrustedFen: null,
        reason: this.reconstructionReason,
        observedBoard: copyBoard(this.observedBoard),
      };
    }
    if (
      this.chess === null ||
      this.desyncReason === null ||
      this.observedBoard === null
    ) {
      throw new Error("Invalid desynchronized chess state");
    }
    const history = this.history.map(copyMove);
    return {
      status: "desynced",
      fen: null,
      lastTrustedFen: this.chess.fen(),
      historyLength: history.length,
      lastMove: history.at(-1) ?? null,
      history,
      reason: this.desyncReason,
      observedBoard: copyBoard(this.observedBoard),
    };
  }

  observe(
    snapshot: BoardSnapshot,
    context: ChessObservationContext = {},
  ): ChessObservationResult {
    if (this.status === "idle") return this.initialize(snapshot);
    if (
      context.sessionTransition === "first-concrete-game-id"
      && (
        this.status === "reconstruction-required"
        || this.status === "desynced"
      )
    ) {
      this.reset();
      return this.initialize(snapshot);
    }
    if (this.status === "reconstruction-required") {
      this.observedBoard = copyBoard(snapshot);
      const state = this.getState();
      if (state.status !== "reconstruction-required") {
        throw new Error("Invalid reconstruction transition");
      }
      return {
        kind: "reconstruction-required",
        reason: state.reason,
        state,
      };
    }
    if (this.status === "desynced") return this.tryRecover(snapshot);
    const result = this.track(snapshot, context);
    if (
      context.sessionTransition === "first-concrete-game-id"
      && (
        result.kind === "reconstruction-required"
        || result.kind === "desynchronized"
      )
    ) {
      this.reset();
      return this.initialize(snapshot);
    }
    return result;
  }

  reset(): void {
    this.status = "idle";
    this.chess = null;
    this.history = [];
    this.reconstructionReason = null;
    this.desyncReason = null;
    this.observedBoard = null;
  }

  adoptReconstruction(
    candidate: ChessReconstructionCandidate,
    observedBoard: BoardSnapshot,
  ): ChessReconstructionAdoptionResult {
    if (this.status !== "reconstruction-required" || this.observedBoard === null) {
      return { kind: "rejected", reason: "tracker-not-awaiting-reconstruction" };
    }
    if (!sameBoardPosition(this.observedBoard, observedBoard)) {
      return { kind: "rejected", reason: "observed-board-mismatch" };
    }
    if (
      candidate.historyLength !== candidate.history.length
      || candidate.fen !== candidate.chess.fen()
      || candidate.turn !== (candidate.chess.turn() === "w" ? "white" : "black")
      || !sameBoardPosition(projectChessBoard(candidate.chess, observedBoard.timestamp), observedBoard)
    ) {
      return { kind: "rejected", reason: "candidate-incoherent" };
    }

    this.status = "tracking";
    this.chess = candidate.chess;
    this.history = candidate.history.map(copyMove);
    this.reconstructionReason = null;
    this.desyncReason = null;
    this.observedBoard = null;
    return { kind: "reconstructed", state: this.trackingState() };
  }

  private initialize(snapshot: BoardSnapshot): ChessObservationResult {
    const initialChess = new Chess();
    if (!sameBoardPosition(projectChessBoard(initialChess, snapshot.timestamp), snapshot)) {
      return this.requireReconstruction(
        snapshot,
        "non-initial-board-without-history",
      );
    }
    this.status = "tracking";
    this.chess = initialChess;
    const state = this.trackingState();
    return { kind: "initialized", state };
  }

  private track(
    snapshot: BoardSnapshot,
    context: ChessObservationContext,
  ): ChessObservationResult {
    const chess = this.requireChess();
    if (chess.isGameOver()) {
      if (sameBoardPosition(projectChessBoard(chess, snapshot.timestamp), snapshot)) {
        return { kind: "unchanged", state: this.trackingState() };
      }
      return this.desynchronize(
        snapshot,
        "authoritative-game-already-over",
        null,
      );
    }
    const match = findMatchingLegalTransition(chess, snapshot);
    if (match.kind === "unchanged") {
      return { kind: "unchanged", state: this.trackingState() };
    }
    if (match.kind === "unique-match") {
      const move = match.candidate.move;
      const applied = chess.move({
        from: move.from as ChessJsSquare,
        to: move.to as ChessJsSquare,
        ...(move.promotion === undefined
          ? {}
          : { promotion: promotionSymbol(move.promotion) }),
      });
      if (applied.after !== match.candidate.fenAfter || chess.fen() !== move.fenAfter) {
        throw new Error("Committed chess move differs from the matched candidate");
      }
      const committed = copyMove(move);
      this.history.push(committed);
      const state = this.trackingState();
      return {
        kind: "move-committed",
        candidateCount: 1,
        move: copyMove(committed),
        state,
      };
    }

    if (
      context.domTransition === "full-resync" &&
      this.history.length === 0
    ) {
      return this.requireReconstruction(snapshot, "initialization-discontinuity");
    }
    const reason: ChessDesyncReason = match.kind === "ambiguous"
      ? "multiple-legal-transitions-match-observed-board"
      : "no-legal-transition-matches-observed-board";
    return this.desynchronize(snapshot, reason, candidateCount(match));
  }

  private tryRecover(snapshot: BoardSnapshot): ChessObservationResult {
    const chess = this.requireChess();
    if (sameBoardPosition(projectChessBoard(chess, snapshot.timestamp), snapshot)) {
      this.status = "tracking";
      this.desyncReason = null;
      this.observedBoard = null;
      return {
        kind: "recovered",
        reason: "observed-board-matches-last-trusted-state",
        state: this.trackingState(),
      };
    }
    return this.desynchronize(
      snapshot,
      "observed-board-still-mismatched",
      null,
    );
  }

  private requireReconstruction(
    snapshot: BoardSnapshot,
    reason: ChessReconstructionReason,
  ): ChessObservationResult {
    this.status = "reconstruction-required";
    this.chess = null;
    this.history = [];
    this.reconstructionReason = reason;
    this.desyncReason = null;
    this.observedBoard = copyBoard(snapshot);
    const state = this.getState();
    if (state.status !== "reconstruction-required") {
      throw new Error("Invalid reconstruction state");
    }
    return { kind: "reconstruction-required", reason, state };
  }

  private desynchronize(
    snapshot: BoardSnapshot,
    reason: ChessDesyncReason,
    matches: number | null,
  ): ChessObservationResult {
    this.requireChess();
    this.status = "desynced";
    this.reconstructionReason = null;
    this.desyncReason = reason;
    this.observedBoard = copyBoard(snapshot);
    const state = this.getState();
    if (state.status !== "desynced") throw new Error("Invalid desync state");
    return {
      kind: "desynchronized",
      candidateCount: matches,
      reason,
      state,
    };
  }

  private trackingState(): TrackingChessState {
    const chess = this.requireChess();
    const history = this.history.map(copyMove);
    return {
      status: "tracking",
      fen: chess.fen(),
      turn: chess.turn() === "w" ? "white" : "black",
      moveCount: history.length,
      historyLength: history.length,
      fullmoveNumber: chess.moveNumber(),
      lastMove: history.at(-1) ?? null,
      history,
      ...readChessRuleStatus(chess),
    };
  }

  private requireChess(): Chess {
    if (this.chess === null) throw new Error("Chess state is unavailable");
    return this.chess;
  }
}
