import type { Logger } from "../diagnostics/logger.js";
import { reportError } from "../diagnostics/lifecycleDiagnostics.js";
import {
  DEFAULT_BOARD_MAX_WAIT_MS,
  DEFAULT_BOARD_STABILIZATION_MS,
  type MoveObserverRuntime,
  type MutationObserverFactory,
  type MutationObserverPort,
} from "./moveObserver.js";
import type { MoveHistoryObserverSnapshot } from "./moveHistoryReader.js";

type SnapshotReadSource = "initial" | "refresh" | number;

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

function sameHistory(
  left: MoveHistoryObserverSnapshot,
  right: MoveHistoryObserverSnapshot,
): boolean {
  if (
    left.status !== right.status
    || left.completeFromStart !== right.completeFromStart
    || left.reason !== right.reason
    || left.source !== right.source
    || left.plies.length !== right.plies.length
  ) return false;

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
  private readonly target: Node & ParentNode;
  private readonly readSnapshot: (timestamp: number) => MoveHistoryObserverSnapshot;
  private readonly observerFactory: MutationObserverFactory;
  private readonly runtime: MoveObserverRuntime;
  private readonly logger: Logger;
  private readonly onSnapshot: (snapshot: MoveHistoryObserverSnapshot) => void;
  private readonly stabilizationMs: number;
  private readonly maxWaitMs: number;
  private observer: MutationObserverPort | null = null;
  private timerHandle: unknown = null;
  private dirtySinceMs: number | null = null;
  private snapshot: MoveHistoryObserverSnapshot | null = null;
  private mutationBatch = 0;

  constructor(options: MoveHistoryObserverOptions) {
    this.target = options.target;
    this.readSnapshot = options.readSnapshot;
    this.observerFactory = options.observerFactory;
    this.runtime = options.runtime;
    this.logger = options.logger;
    this.onSnapshot = options.onSnapshot;
    this.stabilizationMs = options.stabilizationMs ?? DEFAULT_BOARD_STABILIZATION_MS;
    this.maxWaitMs = options.maxWaitMs ?? DEFAULT_BOARD_MAX_WAIT_MS;
  }

  start(): boolean {
    if (this.observer !== null) return false;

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

  stop(): void {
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

  refresh(): void {
    if (this.observer === null) return;
    this.readAndAcceptSnapshot("refresh", true);
  }

  private markDirty(): void {
    this.mutationBatch++;
    const now = this.runtime.now();
    this.dirtySinceMs ??= now;
    const debounceDueMs = now + this.stabilizationMs;
    const maxWaitDueMs = this.dirtySinceMs + this.maxWaitMs;
    const dueMs = Math.min(debounceDueMs, maxWaitDueMs);
    if (this.timerHandle !== null) this.runtime.cancel(this.timerHandle);
    this.timerHandle = this.runtime.schedule(
      () => this.flush(),
      Math.max(0, dueMs - now),
    );
  }

  private flush(): void {
    this.timerHandle = null;
    this.dirtySinceMs = null;
    this.readAndAcceptSnapshot(this.mutationBatch, false);
  }

  private readAndAcceptSnapshot(source: SnapshotReadSource, force: boolean): void {
    let snapshot: MoveHistoryObserverSnapshot;
    try {
      snapshot = this.readSnapshot(this.runtime.now());
    } catch (cause) {
      reportError(
        this.logger,
        `Move history snapshot read failed: batch=${source}`,
        cause,
      );
      return;
    }

    if (!force && this.snapshot !== null && sameHistory(this.snapshot, snapshot)) return;
    this.snapshot = snapshot;
    try {
      this.onSnapshot(snapshot);
    } catch (cause) {
      reportError(this.logger, "Move history snapshot handler failed", cause);
    }
  }
}
