import type { Logger } from "../diagnostics/logger.js";
import { reportError } from "../diagnostics/lifecycleDiagnostics.js";
import { diffBoardSnapshots, type ResyncBoardDiff } from "../game/diffBoardSnapshots.js";
import type { BoardSnapshot, LogicalMoveEvent } from "../game/types.js";
import type { BoardReadResult } from "./boardReader.js";
import { ATTRIBUTE_NAMES } from "./selectors.js";
import {
  formatDiffDiagnostics,
  formatMoveDiagnostics,
} from "./onlineDiagnostics.js";

/** Short v0.1 stabilization window; injectable so measurements can refine it later. */
export const DEFAULT_BOARD_STABILIZATION_MS = 50;
/** Five stabilization windows cap a continuously re-armed trailing debounce. */
export const DEFAULT_BOARD_MAX_WAIT_MS = 250;
/** A short defensive retry uses the same measured stabilization window. */
export const DEFAULT_BOARD_RETRY_MS = 50;
/** Three retries bound recovery to 150 ms after a transient read. */
export const DEFAULT_BOARD_MAX_RETRIES = 3;

type SnapshotReadSource = number | "initial" | `retry-${number}`;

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

export class MoveObserver {
  private readonly target: Node;
  private readonly readSnapshot: (timestamp: number) => BoardReadResult;
  private readonly observerFactory: MutationObserverFactory;
  private readonly runtime: MoveObserverRuntime;
  private readonly logger: Logger;
  private readonly onMove: (event: LogicalMoveEvent) => void;
  private readonly onSnapshot: ((snapshot: BoardSnapshot) => void) | undefined;
  private readonly onResync: ((snapshot: BoardSnapshot, diff: ResyncBoardDiff) => void) | undefined;
  private readonly stabilizationMs: number;
  private readonly maxWaitMs: number;
  private readonly retryMs: number;
  private readonly maxRetries: number;
  private observer: MutationObserverPort | null = null;
  private timerHandle: unknown = null;
  private dirtySinceMs: number | null = null;
  private snapshot: BoardSnapshot | null = null;
  private mutationBatch = 0;
  private readAttempt = 0;
  private retryAttempt = 0;

  constructor(options: MoveObserverOptions) {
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

  start(): boolean {
    if (this.observer !== null) return false;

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

  stop(): void {
    let failed = false;
    let firstFailure: unknown;

    const observer = this.observer;
    if (observer !== null) {
      try {
        observer.disconnect();
        this.observer = null;
      } catch (cause) {
        failed = true;
        firstFailure = cause;
      }
    }

    if (this.timerHandle !== null) {
      const handle = this.timerHandle;
      try {
        this.runtime.cancel(handle);
        this.timerHandle = null;
      } catch (cause) {
        if (!failed) {
          failed = true;
          firstFailure = cause;
        } else {
          reportError(this.logger, "Move observer timer cleanup failed", cause);
        }
      }
    }

    this.dirtySinceMs = null;
    this.retryAttempt = 0;

    if (failed) throw firstFailure;
  }

  markDirty(): void {
    this.mutationBatch++;
    this.logger.debug(`Board mutation observed: batch=${this.mutationBatch}`);
    const now = this.runtime.now();
    this.dirtySinceMs ??= now;
    const debounceDueMs = now + this.stabilizationMs;
    const maxWaitDueMs = this.dirtySinceMs + this.maxWaitMs;
    const dueMs = Math.min(debounceDueMs, maxWaitDueMs);
    const trigger = maxWaitDueMs <= debounceDueMs ? "max-wait" : "debounce";
    if (this.timerHandle !== null) this.runtime.cancel(this.timerHandle);
    this.retryAttempt = 0;
    this.timerHandle = this.runtime.schedule(
      () => this.flush(trigger),
      Math.max(0, dueMs - now),
    );
  }

  getSnapshot(): BoardSnapshot | null {
    return this.snapshot;
  }

  private adoptInitialSnapshot(): void {
    this.readAndAcceptSnapshot("initial");
  }

  private flush(trigger: "debounce" | "max-wait"): void {
    this.timerHandle = null;
    this.dirtySinceMs = null;
    this.logger.debug(`Board snapshot flush: trigger=${trigger}`);
    this.readAndAcceptSnapshot(this.mutationBatch);
  }

  private readAndAcceptSnapshot(source: SnapshotReadSource): void {
    const result = this.readSnapshotWithDiagnostics(source);
    if (result === null) return;
    if (result.kind !== "success") {
      this.logger.debug(`Board snapshot not ready: ${result.reason}`);
      this.scheduleRetry(result.reason);
      return;
    }

    this.retryAttempt = 0;
    this.acceptSnapshot(result.snapshot);
  }

  private acceptSnapshot(snapshot: BoardSnapshot): void {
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
    this.reportInfoDiagnostic(
      "Board diff diagnostics failed",
      () => formatDiffDiagnostics(previous, snapshot, diff),
    );
    if (diff.kind === "resync") {
      this.logger.warn("Ambiguous DOM transition, full resync performed");
      this.notifyResync(snapshot, diff);
      this.notifySnapshot(snapshot);
      return;
    }

    this.notifyMove(diff);
    this.reportInfoDiagnostic(
      "Move diagnostics failed",
      () => formatMoveDiagnostics(diff, snapshot),
    );
    this.notifySnapshot(snapshot);
  }

  private scheduleRetry(reason: string): void {
    if (this.retryAttempt >= this.maxRetries) {
      this.logger.debug(
        `Board snapshot retry exhausted: attempts=${this.retryAttempt}, lastReason=${reason}`,
      );
      return;
    }

    const retry = ++this.retryAttempt;
    this.logger.debug(
      `Board snapshot retry scheduled: attempt=${retry}/${this.maxRetries}, delayMs=${this.retryMs}, reason=${reason}`,
    );
    try {
      this.timerHandle = this.runtime.schedule(() => {
        this.timerHandle = null;
        this.logger.debug(`Board snapshot retry: attempt=${retry}/${this.maxRetries}`);
        this.readAndAcceptSnapshot(`retry-${retry}`);
      }, this.retryMs);
    } catch (cause) {
      this.timerHandle = null;
      reportError(this.logger, "Board snapshot retry schedule failed", cause);
    }
  }

  private readSnapshotWithDiagnostics(batch: SnapshotReadSource): BoardReadResult | null {
    const attempt = ++this.readAttempt;
    let result: BoardReadResult;
    try {
      result = this.readSnapshot(this.runtime.now());
    } catch (cause) {
      reportError(
        this.logger,
        `Board snapshot read failed: attempt=${attempt}, batch=${batch}`,
        cause,
      );
      return null;
    }

    const outcome = result.kind === "success"
      ? "stable"
      : `not-ready:${result.reason}`;
    this.logger.debug(
      `Board snapshot read: attempt=${attempt}, batch=${batch}, result=${outcome}`,
    );
    return result;
  }

  private reportInfoDiagnostic(context: string, createMessage: () => string): void {
    try {
      this.logger.info(createMessage());
    } catch (cause) {
      reportError(this.logger, context, cause);
    }
  }

  private notifyMove(event: LogicalMoveEvent): void {
    try {
      this.onMove(event);
    } catch (cause) {
      reportError(this.logger, "Move handler failed", cause);
    }
  }

  private notifySnapshot(snapshot: BoardSnapshot): void {
    try {
      this.onSnapshot?.(snapshot);
    } catch (cause) {
      reportError(this.logger, "Snapshot handler failed", cause);
    }
  }

  private notifyResync(snapshot: BoardSnapshot, diff: ResyncBoardDiff): void {
    try {
      this.onResync?.(snapshot, diff);
    } catch (cause) {
      reportError(this.logger, "Resync handler failed", cause);
    }
  }
}
