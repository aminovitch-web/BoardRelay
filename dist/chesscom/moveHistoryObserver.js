import { reportError } from "../diagnostics/lifecycleDiagnostics.js";
import { DEFAULT_BOARD_MAX_WAIT_MS, DEFAULT_BOARD_STABILIZATION_MS, } from "./moveObserver.js";
function sameHistory(left, right) {
    if (left.status !== right.status
        || left.completeFromStart !== right.completeFromStart
        || left.reason !== right.reason
        || left.source !== right.source
        || left.plies.length !== right.plies.length)
        return false;
    return left.plies.every((ply, index) => {
        const other = right.plies[index];
        return other !== undefined
            && ply.plyIndex === other.plyIndex
            && ply.moveNumber === other.moveNumber
            && ply.color === other.color
            && ply.notation === other.notation;
    });
}
export class MoveHistoryObserver {
    target;
    readSnapshot;
    observerFactory;
    runtime;
    logger;
    onSnapshot;
    stabilizationMs;
    maxWaitMs;
    observer = null;
    timerHandle = null;
    dirtySinceMs = null;
    snapshot = null;
    mutationBatch = 0;
    constructor(options) {
        this.target = options.target;
        this.readSnapshot = options.readSnapshot;
        this.observerFactory = options.observerFactory;
        this.runtime = options.runtime;
        this.logger = options.logger;
        this.onSnapshot = options.onSnapshot;
        this.stabilizationMs = options.stabilizationMs ?? DEFAULT_BOARD_STABILIZATION_MS;
        this.maxWaitMs = options.maxWaitMs ?? DEFAULT_BOARD_MAX_WAIT_MS;
    }
    start() {
        if (this.observer !== null)
            return false;
        this.observer = this.observerFactory(() => this.markDirty());
        this.observer.observe(this.target, {
            attributes: true,
            characterData: true,
            childList: true,
            subtree: true,
        });
        this.readAndAcceptSnapshot("initial", true);
        return true;
    }
    stop() {
        const observer = this.observer;
        if (observer !== null) {
            observer.disconnect();
            this.observer = null;
        }
        if (this.timerHandle !== null) {
            this.runtime.cancel(this.timerHandle);
            this.timerHandle = null;
        }
        this.dirtySinceMs = null;
    }
    refresh() {
        if (this.observer === null)
            return;
        this.readAndAcceptSnapshot("refresh", true);
    }
    markDirty() {
        this.mutationBatch++;
        const now = this.runtime.now();
        this.dirtySinceMs ??= now;
        const debounceDueMs = now + this.stabilizationMs;
        const maxWaitDueMs = this.dirtySinceMs + this.maxWaitMs;
        const dueMs = Math.min(debounceDueMs, maxWaitDueMs);
        if (this.timerHandle !== null)
            this.runtime.cancel(this.timerHandle);
        this.timerHandle = this.runtime.schedule(() => this.flush(), Math.max(0, dueMs - now));
    }
    flush() {
        this.timerHandle = null;
        this.dirtySinceMs = null;
        this.readAndAcceptSnapshot(this.mutationBatch, false);
    }
    readAndAcceptSnapshot(source, force) {
        let snapshot;
        try {
            snapshot = this.readSnapshot(this.runtime.now());
        }
        catch (cause) {
            reportError(this.logger, `Move history snapshot read failed: batch=${source}`, cause);
            return;
        }
        if (!force && this.snapshot !== null && sameHistory(this.snapshot, snapshot))
            return;
        this.snapshot = snapshot;
        try {
            this.onSnapshot(snapshot);
        }
        catch (cause) {
            reportError(this.logger, "Move history snapshot handler failed", cause);
        }
    }
}
//# sourceMappingURL=moveHistoryObserver.js.map