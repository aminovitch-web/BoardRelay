import { reportError } from "../diagnostics/lifecycleDiagnostics.js";
export const DEFAULT_CLOCK_POLL_INTERVAL_MS = 250;
function sameClockSnapshot(left, right) {
    return (left.white === right.white &&
        left.black === right.black &&
        left.activeColor === right.activeColor);
}
export class ClockObserver {
    target;
    readSnapshot;
    observerFactory;
    runtime;
    logger;
    onSnapshot;
    pollIntervalMs;
    observer = null;
    timerHandle = null;
    snapshot = null;
    running = false;
    constructor(options) {
        this.target = options.target;
        this.readSnapshot = options.readSnapshot;
        this.observerFactory = options.observerFactory;
        this.runtime = options.runtime;
        this.logger = options.logger;
        this.onSnapshot = options.onSnapshot;
        this.pollIntervalMs = options.pollIntervalMs ?? DEFAULT_CLOCK_POLL_INTERVAL_MS;
    }
    start() {
        if (this.running || this.observer !== null)
            return false;
        this.running = true;
        try {
            this.observer = this.observerFactory(() => this.markDirty());
            this.observer.observe(this.target, {
                attributes: true,
                attributeFilter: ["class"],
                characterData: true,
                childList: true,
                subtree: true,
            });
        }
        catch (cause) {
            this.running = false;
            this.observer = null;
            throw cause;
        }
        this.readAndAcceptSnapshot(true);
        this.scheduleNextTick();
        return true;
    }
    stop() {
        this.running = false;
        const observer = this.observer;
        if (observer !== null) {
            observer.disconnect();
            this.observer = null;
        }
        if (this.timerHandle !== null) {
            this.runtime.cancel(this.timerHandle);
            this.timerHandle = null;
        }
    }
    markDirty() {
        if (!this.running)
            return;
        this.readAndAcceptSnapshot(false);
    }
    scheduleNextTick() {
        if (!this.running)
            return;
        if (this.timerHandle !== null) {
            this.runtime.cancel(this.timerHandle);
        }
        this.timerHandle = this.runtime.schedule(() => this.onPollTick(), this.pollIntervalMs);
    }
    onPollTick() {
        this.timerHandle = null;
        if (!this.running)
            return;
        this.readAndAcceptSnapshot(false);
        this.scheduleNextTick();
    }
    readAndAcceptSnapshot(force) {
        let snapshot;
        try {
            snapshot = this.readSnapshot(this.runtime.now());
        }
        catch (cause) {
            reportError(this.logger, "Clock snapshot read failed", cause);
            return;
        }
        if (!force && this.snapshot !== null && sameClockSnapshot(this.snapshot, snapshot)) {
            return;
        }
        this.snapshot = snapshot;
        try {
            this.onSnapshot(snapshot);
        }
        catch (cause) {
            reportError(this.logger, "Clock snapshot handler failed", cause);
        }
    }
}
//# sourceMappingURL=clockObserver.js.map