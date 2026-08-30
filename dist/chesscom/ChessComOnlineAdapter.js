import { consoleLogger } from "../diagnostics/logger.js";
import { monotonicNow } from "../diagnostics/monotonicTime.js";
import { reportError } from "../diagnostics/lifecycleDiagnostics.js";
import { readBoardSnapshot } from "./boardReader.js";
import { readCapturedPieces, } from "./capturedPiecesReader.js";
import { readClocks } from "./clockReader.js";
import { readPlayerContext, } from "./playerContextReader.js";
import { ClockObserver, } from "./clockObserver.js";
import { MoveObserver, } from "./moveObserver.js";
import { MoveHistoryObserver, } from "./moveHistoryObserver.js";
import { readMoveHistory, } from "./moveHistoryReader.js";
import { SELECTORS } from "./selectors.js";
const browserRuntime = {
    now: monotonicNow,
    schedule: (callback, delayMs) => globalThis.setTimeout(callback, delayMs),
    cancel: (handle) => globalThis.clearTimeout(handle),
};
const nativeObserverFactory = (onDirty) => {
    if (typeof MutationObserver === "undefined") {
        throw new Error("MutationObserver is unavailable in this runtime");
    }
    return new MutationObserver(() => onDirty());
};
export class ChessComOnlineAdapter {
    root;
    observerFactory;
    runtime;
    logger;
    stabilizationMs;
    moveObserver = null;
    moveHistoryObserver = null;
    clockObserver = null;
    constructor(options) {
        this.root = options.root;
        this.observerFactory = options.observerFactory ?? nativeObserverFactory;
        this.runtime = options.runtime ?? browserRuntime;
        this.logger = options.logger ?? consoleLogger;
        this.stabilizationMs = options.stabilizationMs;
    }
    detectBoard() {
        const layout = this.root.querySelector(SELECTORS.BOARD_LAYOUT);
        return layout?.querySelector(SELECTORS.BOARD)
            ?? this.root.querySelector(SELECTORS.BOARD);
    }
    readBoard(timestamp = this.runtime.now()) {
        const board = this.detectBoard();
        return board === null
            ? { kind: "not-ready", reason: "board-not-found" }
            : readBoardSnapshot(board, timestamp);
    }
    readState(timestamp = this.runtime.now()) {
        return {
            board: this.readBoard(timestamp),
            clocks: readClocks(this.root, timestamp),
            capturedPieces: readCapturedPieces(this.root, timestamp),
            players: readPlayerContext(this.root, timestamp),
        };
    }
    connect(handlers) {
        if (this.moveObserver !== null ||
            this.moveHistoryObserver !== null ||
            this.clockObserver !== null) {
            return false;
        }
        const board = this.detectBoard();
        if (board === null) {
            this.logger.warn("Chess.com Online board not found");
            return false;
        }
        const historyObserver = new MoveHistoryObserver({
            target: this.root,
            readSnapshot: (timestamp) => readMoveHistory(this.root, timestamp),
            observerFactory: this.observerFactory,
            runtime: this.runtime,
            logger: this.logger,
            onSnapshot: (snapshot) => handlers.onMoveHistory?.(snapshot),
            ...(this.stabilizationMs === undefined ? {} : { stabilizationMs: this.stabilizationMs }),
        });
        const clockObserver = new ClockObserver({
            target: this.root,
            readSnapshot: (timestamp) => readClocks(this.root, timestamp),
            observerFactory: this.observerFactory,
            runtime: this.runtime,
            logger: this.logger,
            onSnapshot: (snapshot) => handlers.onClock?.(snapshot),
        });
        const observer = new MoveObserver({
            target: board,
            readSnapshot: (timestamp) => readBoardSnapshot(board, timestamp),
            observerFactory: this.observerFactory,
            runtime: this.runtime,
            logger: this.logger,
            onMove: handlers.onMove,
            ...(handlers.onSnapshot === undefined ? {} : { onSnapshot: handlers.onSnapshot }),
            ...(handlers.onResync === undefined ? {} : { onResync: handlers.onResync }),
            ...(this.stabilizationMs === undefined ? {} : { stabilizationMs: this.stabilizationMs }),
        });
        this.moveHistoryObserver = historyObserver;
        this.clockObserver = clockObserver;
        this.moveObserver = observer;
        try {
            if (!historyObserver.start()) {
                this.moveHistoryObserver = null;
                this.clockObserver = null;
                this.moveObserver = null;
                return false;
            }
            if (!clockObserver.start()) {
                historyObserver.stop();
                this.moveHistoryObserver = null;
                this.clockObserver = null;
                this.moveObserver = null;
                return false;
            }
            if (observer.start())
                return true;
            clockObserver.stop();
            historyObserver.stop();
            this.moveHistoryObserver = null;
            this.clockObserver = null;
            this.moveObserver = null;
            return false;
        }
        catch (cause) {
            try {
                observer.stop();
                this.moveObserver = null;
            }
            catch (cleanupCause) {
                reportError(this.logger, "Adapter start cleanup failed", cleanupCause);
            }
            try {
                clockObserver.stop();
                this.clockObserver = null;
            }
            catch (cleanupCause) {
                reportError(this.logger, "Clock observer cleanup failed", cleanupCause);
            }
            try {
                historyObserver.stop();
                this.moveHistoryObserver = null;
            }
            catch (cleanupCause) {
                reportError(this.logger, "Move history cleanup failed", cleanupCause);
            }
            throw cause;
        }
    }
    refreshMoveHistory() {
        this.moveHistoryObserver?.refresh();
    }
    disconnect() {
        try {
            this.moveObserver?.stop();
            this.moveObserver = null;
        }
        finally {
            try {
                this.clockObserver?.stop();
                this.clockObserver = null;
            }
            finally {
                this.moveHistoryObserver?.stop();
                this.moveHistoryObserver = null;
            }
        }
    }
}
//# sourceMappingURL=ChessComOnlineAdapter.js.map