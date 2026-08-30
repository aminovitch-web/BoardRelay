import type { MoveHistoryPly, MoveHistorySnapshotReason, MoveHistoryStatus } from "../chess/moveHistoryTypes.js";
declare const MOVE_HISTORY_SOURCE = "chesscom-dom-move-list";
export interface MoveHistoryObserverSnapshot {
    readonly status: MoveHistoryStatus;
    readonly completeFromStart: boolean;
    readonly reason: MoveHistorySnapshotReason | null;
    readonly source: typeof MOVE_HISTORY_SOURCE;
    readonly timestamp: number;
    readonly plies: readonly MoveHistoryPly[];
}
export declare function readMoveHistory(root: ParentNode, timestamp: number): MoveHistoryObserverSnapshot;
export {};
