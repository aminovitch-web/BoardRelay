import { consoleLogger, type Logger } from "../diagnostics/logger.js";
import { monotonicNow } from "../diagnostics/monotonicTime.js";
import { reportError } from "../diagnostics/lifecycleDiagnostics.js";
import type { BoardSnapshot, LogicalMoveEvent } from "../game/types.js";
import { readBoardSnapshot, type BoardReadResult } from "./boardReader.js";
import {
  readCapturedPieces,
  type CapturedPiecesSnapshot,
} from "./capturedPiecesReader.js";
import { readClocks, type ClockSnapshot } from "./clockReader.js";
import {
  readPlayerContext,
  type PlayerContext,
} from "./playerContextReader.js";
import {
  ClockObserver,
} from "./clockObserver.js";
import {
  MoveObserver,
  type MoveObserverRuntime,
  type MutationObserverFactory,
} from "./moveObserver.js";
import {
  MoveHistoryObserver,
} from "./moveHistoryObserver.js";
import {
  readMoveHistory,
  type MoveHistoryObserverSnapshot,
} from "./moveHistoryReader.js";
import { SELECTORS } from "./selectors.js";

export interface ChessComOnlineState {
  readonly board: BoardReadResult;
  readonly clocks: ClockSnapshot;
  readonly capturedPieces: CapturedPiecesSnapshot;
  readonly players: PlayerContext;
}

export interface ChessComOnlineAdapterOptions {
  readonly root: ParentNode;
  readonly observerFactory?: MutationObserverFactory;
  readonly runtime?: MoveObserverRuntime;
  readonly logger?: Logger;
  readonly stabilizationMs?: number;
}

export interface AdapterEventHandlers {
  readonly onMove: (event: LogicalMoveEvent) => void;
  readonly onSnapshot?: (snapshot: BoardSnapshot) => void;
  readonly onResync?: (snapshot: BoardSnapshot) => void;
  readonly onMoveHistory?: (snapshot: MoveHistoryObserverSnapshot) => void;
  readonly onClock?: (snapshot: ClockSnapshot) => void;
}

const browserRuntime: MoveObserverRuntime = {
  now: monotonicNow,
  schedule: (callback, delayMs) => globalThis.setTimeout(callback, delayMs),
  cancel: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof globalThis.setTimeout>),
};

const nativeObserverFactory: MutationObserverFactory = (onDirty) => {
  if (typeof MutationObserver === "undefined") {
    throw new Error("MutationObserver is unavailable in this runtime");
  }
  return new MutationObserver(() => onDirty());
};

export class ChessComOnlineAdapter {
  private readonly root: ParentNode;
  private readonly observerFactory: MutationObserverFactory;
  private readonly runtime: MoveObserverRuntime;
  private readonly logger: Logger;
  private readonly stabilizationMs: number | undefined;
  private moveObserver: MoveObserver | null = null;
  private moveHistoryObserver: MoveHistoryObserver | null = null;
  private clockObserver: ClockObserver | null = null;

  constructor(options: ChessComOnlineAdapterOptions) {
    this.root = options.root;
    this.observerFactory = options.observerFactory ?? nativeObserverFactory;
    this.runtime = options.runtime ?? browserRuntime;
    this.logger = options.logger ?? consoleLogger;
    this.stabilizationMs = options.stabilizationMs;
  }

  detectBoard(): Element | null {
    const layout = this.root.querySelector(SELECTORS.BOARD_LAYOUT);
    return layout?.querySelector(SELECTORS.BOARD)
      ?? this.root.querySelector(SELECTORS.BOARD);
  }

  readBoard(timestamp = this.runtime.now()): BoardReadResult {
    const board = this.detectBoard();
    return board === null
      ? { kind: "not-ready", reason: "board-not-found" }
      : readBoardSnapshot(board, timestamp);
  }

  readState(timestamp = this.runtime.now()): ChessComOnlineState {
    return {
      board: this.readBoard(timestamp),
      clocks: readClocks(this.root, timestamp),
      capturedPieces: readCapturedPieces(this.root, timestamp),
      players: readPlayerContext(this.root, timestamp),
    };
  }

  connect(handlers: AdapterEventHandlers): boolean {
    if (
      this.moveObserver !== null ||
      this.moveHistoryObserver !== null ||
      this.clockObserver !== null
    ) {
      return false;
    }

    const board = this.detectBoard();
    if (board === null) {
      this.logger.warn("Chess.com Online board not found");
      return false;
    }

    const historyObserver = new MoveHistoryObserver({
      target: this.root as Node & ParentNode,
      readSnapshot: (timestamp) => readMoveHistory(this.root, timestamp),
      observerFactory: this.observerFactory,
      runtime: this.runtime,
      logger: this.logger,
      onSnapshot: (snapshot) => handlers.onMoveHistory?.(snapshot),
      ...(this.stabilizationMs === undefined ? {} : { stabilizationMs: this.stabilizationMs }),
    });
    const clockObserver = new ClockObserver({
      target: this.root as Node & ParentNode,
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
      if (observer.start()) return true;
      clockObserver.stop();
      historyObserver.stop();
      this.moveHistoryObserver = null;
      this.clockObserver = null;
      this.moveObserver = null;
      return false;
    } catch (cause) {
      try {
        observer.stop();
        this.moveObserver = null;
      } catch (cleanupCause) {
        reportError(this.logger, "Adapter start cleanup failed", cleanupCause);
      }
      try {
        clockObserver.stop();
        this.clockObserver = null;
      } catch (cleanupCause) {
        reportError(this.logger, "Clock observer cleanup failed", cleanupCause);
      }
      try {
        historyObserver.stop();
        this.moveHistoryObserver = null;
      } catch (cleanupCause) {
        reportError(this.logger, "Move history cleanup failed", cleanupCause);
      }
      throw cause;
    }
  }

  refreshMoveHistory(): void {
    this.moveHistoryObserver?.refresh();
  }

  disconnect(): void {
    try {
      this.moveObserver?.stop();
      this.moveObserver = null;
    } finally {
      try {
        this.clockObserver?.stop();
        this.clockObserver = null;
      } finally {
        this.moveHistoryObserver?.stop();
        this.moveHistoryObserver = null;
      }
    }
  }
}
