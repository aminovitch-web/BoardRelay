import type { Logger } from "../diagnostics/logger.js";
import type { MoveObserverRuntime, MutationObserverFactory } from "./moveObserver.js";
import type { ClockSnapshot } from "./clockReader.js";
export declare const DEFAULT_CLOCK_POLL_INTERVAL_MS = 250;
export interface ClockObserverOptions {
    readonly target: Node & ParentNode;
    readonly readSnapshot: (timestamp: number) => ClockSnapshot;
    readonly observerFactory: MutationObserverFactory;
    readonly runtime: MoveObserverRuntime;
    readonly logger: Logger;
    readonly onSnapshot: (snapshot: ClockSnapshot) => void;
    readonly pollIntervalMs?: number;
}
export declare class ClockObserver {
    private readonly target;
    private readonly readSnapshot;
    private readonly observerFactory;
    private readonly runtime;
    private readonly logger;
    private readonly onSnapshot;
    private readonly pollIntervalMs;
    private observer;
    private timerHandle;
    private snapshot;
    private running;
    constructor(options: ClockObserverOptions);
    start(): boolean;
    stop(): void;
    private markDirty;
    private scheduleNextTick;
    private onPollTick;
    private readAndAcceptSnapshot;
}
