import type { Logger } from "../diagnostics/logger.js";
import { type ResyncBoardDiff } from "../game/diffBoardSnapshots.js";
import type { BoardSnapshot, LogicalMoveEvent } from "../game/types.js";
import type { BoardReadResult } from "./boardReader.js";
/** Short v0.1 stabilization window; injectable so measurements can refine it later. */
export declare const DEFAULT_BOARD_STABILIZATION_MS = 50;
/** Five stabilization windows cap a continuously re-armed trailing debounce. */
export declare const DEFAULT_BOARD_MAX_WAIT_MS = 250;
/** A short defensive retry uses the same measured stabilization window. */
export declare const DEFAULT_BOARD_RETRY_MS = 50;
/** Three retries bound recovery to 150 ms after a transient read. */
export declare const DEFAULT_BOARD_MAX_RETRIES = 3;
export interface MutationObserverPort {
    observe(target: Node, options: MutationObserverInit): void;
    disconnect(): void;
}
export type MutationObserverFactory = (onDirty: () => void) => MutationObserverPort;
export interface MoveObserverRuntime {
    now(): number;
    schedule(callback: () => void, delayMs: number): unknown;
    cancel(handle: unknown): void;
}
export interface MoveObserverOptions {
    readonly target: Node;
    readonly readSnapshot: (timestamp: number) => BoardReadResult;
    readonly observerFactory: MutationObserverFactory;
    readonly runtime: MoveObserverRuntime;
    readonly logger: Logger;
    readonly onMove: (event: LogicalMoveEvent) => void;
    readonly onSnapshot?: (snapshot: BoardSnapshot) => void;
    readonly onResync?: (snapshot: BoardSnapshot, diff: ResyncBoardDiff) => void;
    readonly stabilizationMs?: number;
    readonly maxWaitMs?: number;
    readonly retryMs?: number;
    readonly maxRetries?: number;
}
export declare class MoveObserver {
    private readonly target;
    private readonly readSnapshot;
    private readonly observerFactory;
    private readonly runtime;
    private readonly logger;
    private readonly onMove;
    private readonly onSnapshot;
    private readonly onResync;
    private readonly stabilizationMs;
    private readonly maxWaitMs;
    private readonly retryMs;
    private readonly maxRetries;
    private observer;
    private timerHandle;
    private dirtySinceMs;
    private snapshot;
    private mutationBatch;
    private readAttempt;
    private retryAttempt;
    constructor(options: MoveObserverOptions);
    start(): boolean;
    stop(): void;
    markDirty(): void;
    getSnapshot(): BoardSnapshot | null;
    private adoptInitialSnapshot;
    private flush;
    private readAndAcceptSnapshot;
    private acceptSnapshot;
    private scheduleRetry;
    private readSnapshotWithDiagnostics;
    private reportInfoDiagnostic;
    private notifyMove;
    private notifySnapshot;
    private notifyResync;
}
