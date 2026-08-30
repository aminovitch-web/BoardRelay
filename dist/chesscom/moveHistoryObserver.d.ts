import type { Logger } from "../diagnostics/logger.js";
import { type MoveObserverRuntime, type MutationObserverFactory } from "./moveObserver.js";
import type { MoveHistoryObserverSnapshot } from "./moveHistoryReader.js";
export interface MoveHistoryObserverOptions {
    readonly target: Node & ParentNode;
    readonly readSnapshot: (timestamp: number) => MoveHistoryObserverSnapshot;
    readonly observerFactory: MutationObserverFactory;
    readonly runtime: MoveObserverRuntime;
    readonly logger: Logger;
    readonly onSnapshot: (snapshot: MoveHistoryObserverSnapshot) => void;
    readonly stabilizationMs?: number;
    readonly maxWaitMs?: number;
}
export declare class MoveHistoryObserver {
    private readonly target;
    private readonly readSnapshot;
    private readonly observerFactory;
    private readonly runtime;
    private readonly logger;
    private readonly onSnapshot;
    private readonly stabilizationMs;
    private readonly maxWaitMs;
    private observer;
    private timerHandle;
    private dirtySinceMs;
    private snapshot;
    private mutationBatch;
    constructor(options: MoveHistoryObserverOptions);
    start(): boolean;
    stop(): void;
    refresh(): void;
    private markDirty;
    private flush;
    private readAndAcceptSnapshot;
}
