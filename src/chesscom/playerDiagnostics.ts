import type { BoardSnapshot, Color } from "../game/types.js";
import type { ClockSnapshot } from "./clockReader.js";
import { countBoardPieces } from "./onlineDiagnostics.js";
import type {
  AuthenticatedIdentity,
  PlayerContext,
  PlayerContextMismatch,
  PlayerContextUnavailableReason,
} from "./playerContextReader.js";

export type PerspectiveUnavailableReason =
  | PlayerContextUnavailableReason
  | "player-context-mismatch"
  | "local-player-color-unavailable"
  | "opponent-player-color-unavailable"
  | "player-colors-not-opposite"
  | "non-standard-board-piece-count";

export type ClockContext =
  | {
      readonly kind: "available";
      readonly localColor: Color;
      readonly localTime: string | null;
      readonly opponentColor: Color;
      readonly opponentTime: string | null;
    }
  | {
      readonly kind: "unavailable";
      readonly reason: PerspectiveUnavailableReason;
      readonly localColor: null;
      readonly localTime: null;
      readonly opponentColor: null;
      readonly opponentTime: null;
    };

export type RelativePieceContext =
  | {
      readonly kind: "available";
      readonly whitePieces: number;
      readonly blackPieces: number;
      readonly localColor: Color;
      readonly localPieces: number;
      readonly localMissing: number;
      readonly opponentColor: Color;
      readonly opponentPieces: number;
      readonly opponentMissing: number;
    }
  | {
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

export type GameStateSummary =
  | {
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
    }
  | {
      readonly kind: "unavailable";
      readonly reason: PerspectiveUnavailableReason;
      readonly whitePieces: number;
      readonly blackPieces: number;
    };

type ResolvedColorPair =
  | {
      readonly kind: "available";
      readonly localColor: Color;
      readonly opponentColor: Color;
    }
  | {
      readonly kind: "unavailable";
      readonly reason: PerspectiveUnavailableReason;
    };

function resolveColorPair(context: PlayerContext): ResolvedColorPair {
  if (context.unavailableReason !== null) {
    return { kind: "unavailable", reason: context.unavailableReason };
  }
  if (context.mismatches.length > 0) {
    return { kind: "unavailable", reason: "player-context-mismatch" };
  }
  if (context.local.color === null) {
    return { kind: "unavailable", reason: "local-player-color-unavailable" };
  }
  if (context.opponent.color === null) {
    return { kind: "unavailable", reason: "opponent-player-color-unavailable" };
  }
  if (context.local.color === context.opponent.color) {
    return { kind: "unavailable", reason: "player-colors-not-opposite" };
  }
  return {
    kind: "available",
    localColor: context.local.color,
    opponentColor: context.opponent.color,
  };
}

function unavailableClockContext(
  reason: PerspectiveUnavailableReason,
): ClockContext {
  return {
    kind: "unavailable",
    reason,
    localColor: null,
    localTime: null,
    opponentColor: null,
    opponentTime: null,
  };
}

export function deriveClockContext(
  clocks: ClockSnapshot,
  players: PlayerContext,
): ClockContext {
  const colors = resolveColorPair(players);
  if (colors.kind === "unavailable") return unavailableClockContext(colors.reason);
  return {
    kind: "available",
    localColor: colors.localColor,
    localTime: clocks[colors.localColor],
    opponentColor: colors.opponentColor,
    opponentTime: clocks[colors.opponentColor],
  };
}

function unavailablePieceContext(
  reason: PerspectiveUnavailableReason,
  whitePieces: number,
  blackPieces: number,
): RelativePieceContext {
  return {
    kind: "unavailable",
    reason,
    whitePieces,
    blackPieces,
    localColor: null,
    localPieces: null,
    localMissing: null,
    opponentColor: null,
    opponentPieces: null,
    opponentMissing: null,
  };
}

export function deriveRelativePieceContext(
  snapshot: BoardSnapshot,
  players: PlayerContext,
): RelativePieceContext {
  const counts = countBoardPieces(snapshot);
  if (counts.white > 16 || counts.black > 16) {
    return unavailablePieceContext(
      "non-standard-board-piece-count",
      counts.white,
      counts.black,
    );
  }

  const colors = resolveColorPair(players);
  if (colors.kind === "unavailable") {
    return unavailablePieceContext(colors.reason, counts.white, counts.black);
  }
  const localPieces = counts[colors.localColor];
  const opponentPieces = counts[colors.opponentColor];
  return {
    kind: "available",
    whitePieces: counts.white,
    blackPieces: counts.black,
    localColor: colors.localColor,
    localPieces,
    localMissing: 16 - localPieces,
    opponentColor: colors.opponentColor,
    opponentPieces,
    opponentMissing: 16 - opponentPieces,
  };
}

export function deriveGameStateSummary(
  snapshot: BoardSnapshot,
  clocks: ClockSnapshot,
  players: PlayerContext,
): GameStateSummary {
  const clockContext = deriveClockContext(clocks, players);
  const pieces = deriveRelativePieceContext(snapshot, players);
  if (clockContext.kind === "unavailable") {
    return {
      kind: "unavailable",
      reason: clockContext.reason,
      whitePieces: pieces.whitePieces,
      blackPieces: pieces.blackPieces,
    };
  }
  if (pieces.kind === "unavailable") {
    return {
      kind: "unavailable",
      reason: pieces.reason,
      whitePieces: pieces.whitePieces,
      blackPieces: pieces.blackPieces,
    };
  }
  return {
    kind: "available",
    localUsername: players.local.username,
    localColor: clockContext.localColor,
    localTime: clockContext.localTime,
    localPieces: pieces.localPieces,
    localMissing: pieces.localMissing,
    opponentUsername: players.opponent.username,
    opponentColor: clockContext.opponentColor,
    opponentTime: clockContext.opponentTime,
    opponentPieces: pieces.opponentPieces,
    opponentMissing: pieces.opponentMissing,
    whitePieces: pieces.whitePieces,
    blackPieces: pieces.blackPieces,
  };
}

function formatValue(value: string | number | null): string {
  return value === null ? "unavailable" : String(value);
}

export function formatAuthenticatedIdentity(identity: AuthenticatedIdentity): string {
  if (identity.kind === "unavailable") {
    return `Authenticated identity unavailable: ${identity.reason}`;
  }
  return [
    "Authenticated identity",
    `username: ${identity.username}`,
    `source: ${identity.source}`,
  ].join("\n");
}

export function formatPlayerContext(context: PlayerContext): string {
  if (context.unavailableReason !== null) {
    return `Player context unavailable: ${context.unavailableReason}`;
  }
  return [
    "Player context",
    `localUsername: ${formatValue(context.local.username)}`,
    `localPosition: ${formatValue(context.local.position)}`,
    `localColor: ${formatValue(context.local.color)}`,
    `opponentUsername: ${formatValue(context.opponent.username)}`,
    `opponentPosition: ${formatValue(context.opponent.position)}`,
    `opponentColor: ${formatValue(context.opponent.color)}`,
  ].join("\n");
}

export function formatPlayerContextMismatch(mismatch: PlayerContextMismatch): string {
  const lines = [
    "Player context mismatch",
    `kind: ${mismatch.kind}`,
    `position: ${mismatch.position}`,
  ];
  if (mismatch.kind === "positional-clock-conflict") {
    lines.push(`colors: ${mismatch.colors.join(",")}`);
  } else if (mismatch.kind === "position-color-conflict") {
    lines.push(
      `topColor: ${mismatch.topColor}`,
      `bottomColor: ${mismatch.bottomColor}`,
    );
  }
  return lines.join("\n");
}

export function formatClockContext(context: ClockContext): string {
  if (context.kind === "unavailable") {
    return `Clock context unavailable: ${context.reason}`;
  }
  return [
    "Clock context",
    `localTime: ${formatValue(context.localTime)}`,
    `opponentTime: ${formatValue(context.opponentTime)}`,
  ].join("\n");
}

export function formatGameStateSummary(summary: GameStateSummary): string {
  if (summary.kind === "unavailable") {
    return `Game state summary unavailable: ${summary.reason}`;
  }
  return [
    "Game state summary",
    `localUsername: ${formatValue(summary.localUsername)}`,
    `localColor: ${summary.localColor}`,
    `localTime: ${formatValue(summary.localTime)}`,
    `localPieces: ${summary.localPieces}`,
    `localMissing: ${summary.localMissing}`,
    `opponentUsername: ${formatValue(summary.opponentUsername)}`,
    `opponentColor: ${summary.opponentColor}`,
    `opponentTime: ${formatValue(summary.opponentTime)}`,
    `opponentPieces: ${summary.opponentPieces}`,
    `opponentMissing: ${summary.opponentMissing}`,
  ].join("\n");
}
