import type { Color } from "../game/types.js";

export type MoveHistoryStatus =
  | "history-ready"
  | "history-empty"
  | "history-partial"
  | "history-hydrating"
  | "history-malformed"
  | "history-unavailable";

export type MoveHistorySnapshotReason =
  | "no-moves-observed"
  | "history-incomplete"
  | "history-hydrating"
  | "history-malformed"
  | "history-start-missing"
  | "history-gap"
  | "history-ellipsis"
  | "history-loading-placeholder"
  | "history-virtualization-unconfirmed"
  | "trusted-move-history-dom-unconfirmed";

export interface MoveHistoryPly {
  readonly plyIndex: number;
  readonly moveNumber: number;
  readonly color: Color;
  readonly notation: string;
}

export interface MoveHistorySnapshotBase {
  readonly gameId: string | null;
  readonly sessionEpoch: number;
  readonly revision: number;
  readonly timestamp: number;
  readonly source: string;
  readonly observedBoardRevision: number;
  readonly plies: readonly MoveHistoryPly[];
}

export interface MoveHistoryReadySnapshot extends MoveHistorySnapshotBase {
  readonly status: "history-ready";
  readonly completeFromStart: true;
  readonly reason: null;
}

export interface MoveHistoryUnavailableSnapshot extends MoveHistorySnapshotBase {
  readonly status: Exclude<MoveHistoryStatus, "history-ready">;
  readonly completeFromStart: boolean;
  readonly reason: MoveHistorySnapshotReason;
}

export type MoveHistorySnapshot =
  | MoveHistoryReadySnapshot
  | MoveHistoryUnavailableSnapshot;
