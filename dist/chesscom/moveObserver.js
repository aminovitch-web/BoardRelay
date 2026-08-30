import { reportError } from "../diagnostics/lifecycleDiagnostics.js";
import { diffBoardSnapshots } from "../game/diffBoardSnapshots.js";
import { ATTRIBUTE_NAMES } from "./selectors.js";
import { formatDiffDiagnostics, formatMoveDiagnostics, } from "./onlineDiagnostics.js";
/** Short v0.1 stabilization window; injectable so measurements can refine it later. */
export const DEFAULT_BOARD_STABILIZATION_MS = 50;
/** Five stabilization windows cap a continuously re-armed trailing debounce. */
export const DEFAULT_BOARD_MAX_WAIT_MS = 250;
/** A short defensive retry uses the same measured stabilization window. */
export const DEFAULT_BOARD_RETRY_MS = 50;
/** Three retries bound recovery to 150 ms after a transient read. */
export const DEFAULT_BOARD_MAX_RETRIES = 3;
export class MoveObserver {
    target;
    readSnapshot;
    observerFactory;
    runtime;
    logger;
    onMove;
    onSnapshot;
    onResync;
    stabilizationMs;
    maxWaitMs;
    retryMs;
    maxRetries;
    observer = null;
    timerHandle = null;
    dirtySinceMs = null;
    snapshot = null;
    mutationBatch = 0;
    readAttempt = 0;
    retryAttempt = 0;
    constructor(options) {
        this.target = options.target;
        this.readSnapshot = options.readSnapshot;
        this.observerFactory = options.observerFactory;
        this.runtime = options.runtime;
        this.logger = options.logger;
        this.onMove = options.onMove;
        this.onSnapshot = options.onSnapshot;
        this.onResync = options.onResync;
        this.stabilizationMs = options.stabilizationMs ?? DEFAULT_BOARD_STABILIZATION_MS;
        this.maxWaitMs = options.maxWaitMs ?? DEFAULT_BOARD_MAX_WAIT_MS;
        this.retryMs = options.retryMs ?? DEFAULT_BOARD_RETRY_MS;
        this.maxRetries = options.maxRetries ?? DEFAULT_BOARD_MAX_RETRIES;
    }
    start() {
        if (this.observer !== null)
            return false;
        this.observer = this.observerFactory(() => this.markDirty());
        this.observer.observe(this.target, {
            attributes: true,
            attributeFilter: [ATTRIBUTE_NAMES.CLASS],
            childList: true,
            subtree: true,
        });
        this.adoptInitialSnapshot();
        return true;
    }
    stop() {
        let failed = false;
        let firstFailure;
        const observer = this.observer;
        if (observer !== null) {
            try {
                observer.disconnect();
                this.observer = null;
            }
            catch (cause) {
                failed = true;
                firstFailure = cause;
            }
        }
        if (this.timerHandle !== null) {
            const handle = this.timerHandle;
            try {
                this.runtime.cancel(handle);
                this.timerHandle = null;
            }
            catch (cause) {
                if (!failed) {
                    failed = true;
                    firstFailure = cause;
                }
                else {
                    reportError(this.logger, "Move observer timer cleanup failed", cause);
                }
            }
        }
        this.dirtySinceMs = null;
        this.retryAttempt = 0;
        if (failed)
            throw firstFailure;
    }
    markDirty() {
        this.mutationBatch++;
        this.logger.debug(`Board mutation observed: batch=${this.mutationBatch}`);
        const now = this.runtime.now();
        this.dirtySinceMs ??= now;
        const debounceDueMs = now + this.stabilizationMs;
        const maxWaitDueMs = this.dirtySinceMs + this.maxWaitMs;
        const dueMs = Math.min(debounceDueMs, maxWaitDueMs);
        const trigger = maxWaitDueMs <= debounceDueMs ? "max-wait" : "debounce";
        if (this.timerHandle !== null)
            this.runtime.cancel(this.timerHandle);
        this.retryAttempt = 0;
        this.timerHandle = this.runtime.schedule(() => this.flush(trigger), Math.max(0, dueMs - now));
    }
    getSnapshot() {
        return this.snapshot;
    }
    adoptInitialSnapshot() {
        this.readAndAcceptSnapshot("initial");
    }
    flush(trigger) {
        this.timerHandle = null;
        this.dirtySinceMs = null;
        this.logger.debug(`Board snapshot flush: trigger=${trigger}`);
        this.readAndAcceptSnapshot(this.mutationBatch);
    }
    readAndAcceptSnapshot(source) {
        const result = this.readSnapshotWithDiagnostics(source);
        if (result === null)
            return;
        if (result.kind !== "success") {
            this.logger.debug(`Board snapshot not ready: ${result.reason}`);
            this.scheduleRetry(result.reason);
            return;
        }
        this.retryAttempt = 0;
        this.acceptSnapshot(result.snapshot);
    }
    acceptSnapshot(snapshot) {
        if (this.snapshot === null) {
            this.snapshot = snapshot;
            this.logger.info("Board snapshot synchronized");
            this.notifySnapshot(snapshot);
            return;
        }
        const previous = this.snapshot;
        const diff = diffBoardSnapshots(previous, snapshot);
        this.snapshot = snapshot;
        if (diff.kind === "none") {
            this.notifySnapshot(snapshot);
            return;
        }
        this.reportInfoDiagnostic("Board diff diagnostics failed", () => formatDiffDiagnostics(previous, snapshot, diff));
        if (diff.kind === "resync") {
            this.logger.warn("Ambiguous DOM transition, full resync performed");
            this.notifyResync(snapshot, diff);
            this.notifySnapshot(snapshot);
            return;
        }
        this.notifyMove(diff);
        this.reportInfoDiagnostic("Move diagnostics failed", () => formatMoveDiagnostics(diff, snapshot));
        this.notifySnapshot(snapshot);
    }
    scheduleRetry(reason) {
        if (this.retryAttempt >= this.maxRetries) {
            this.logger.debug(`Board snapshot retry exhausted: attempts=${this.retryAttempt}, lastReason=${reason}`);
            return;
        }
        const retry = ++this.retryAttempt;
        this.logger.debug(`Board snapshot retry scheduled: attempt=${retry}/${this.maxRetries}, delayMs=${this.retryMs}, reason=${reason}`);
        try {
            this.timerHandle = this.runtime.schedule(() => {
                this.timerHandle = null;
                this.logger.debug(`Board snapshot retry: attempt=${retry}/${this.maxRetries}`);
                this.readAndAcceptSnapshot(`retry-${retry}`);
            }, this.retryMs);
        }
        catch (cause) {
            this.timerHandle = null;
            reportError(this.logger, "Board snapshot retry schedule failed", cause);
        }
    }
    readSnapshotWithDiagnostics(batch) {
        const attempt = ++this.readAttempt;
        let result;
        try {
            result = this.readSnapshot(this.runtime.now());
        }
        catch (cause) {
            reportError(this.logger, `Board snapshot read failed: attempt=${attempt}, batch=${batch}`, cause);
            return null;
        }
        const outcome = result.kind === "success"
            ? "stable"
            : `not-ready:${result.reason}`;
        this.logger.debug(`Board snapshot read: attempt=${attempt}, batch=${batch}, result=${outcome}`);
        return result;
    }
    reportInfoDiagnostic(context, createMessage) {
        try {
            this.logger.info(createMessage());
        }
        catch (cause) {
            reportError(this.logger, context, cause);
        }
    }
    notifyMove(event) {
        try {
            this.onMove(event);
        }
        catch (cause) {
            reportError(this.logger, "Move handler failed", cause);
        }
    }
    notifySnapshot(snapshot) {
        try {
            this.onSnapshot?.(snapshot);
        }
        catch (cause) {
            reportError(this.logger, "Snapshot handler failed", cause);
        }
    }
    notifyResync(snapshot, diff) {
        try {
            this.onResync?.(snapshot, diff);
        }
        catch (cause) {
            reportError(this.logger, "Resync handler failed", cause);
        }
    }
}
//# sourceMappingURL=moveObserver.js.map