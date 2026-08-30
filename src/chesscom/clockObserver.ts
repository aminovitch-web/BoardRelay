import type { Logger } from "../diagnostics/logger.js";
import { reportError } from "../diagnostics/lifecycleDiagnostics.js";
import type {
  MoveObserverRuntime,
  MutationObserverFactory,
  MutationObserverPort,
} from "./moveObserver.js";
import type { ClockSnapshot } from "./clockReader.js";

export const DEFAULT_CLOCK_POLL_INTERVAL_MS = 250;

export interface ClockObserverOptions {
  readonly target: Node & ParentNode;
  readonly readSnapshot: (timestamp: number) => ClockSnapshot;
  readonly observerFactory: MutationObserverFactory;
  readonly runtime: MoveObserverRuntime;
  readonly logger: Logger;
  readonly onSnapshot: (snapshot: ClockSnapshot) => void;
  readonly pollIntervalMs?: number;
}

function sameClockSnapshot(left: ClockSnapshot, right: ClockSnapshot): boolean {
  return (
    left.white === right.white &&
    left.black === right.black &&
    left.activeColor === right.activeColor
  );
}

export class ClockObserver {
  private readonly target: Node & ParentNode;
  private readonly readSnapshot: (timestamp: number) => ClockSnapshot;
  private readonly observerFactory: MutationObserverFactory;
  private readonly runtime: MoveObserverRuntime;
  private readonly logger: Logger;
  private readonly onSnapshot: (snapshot: ClockSnapshot) => void;
  private readonly pollIntervalMs: number;
  private observer: MutationObserverPort | null = null;
  private timerHandle: unknown = null;
  private snapshot: ClockSnapshot | null = null;
  private running = false;

  constructor(options: ClockObserverOptions) {
    this.target = options.target;
    this.readSnapshot = options.readSnapshot;
    this.observerFactory = options.observerFactory;
    this.runtime = options.runtime;
    this.logger = options.logger;
    this.onSnapshot = options.onSnapshot;
    this.pollIntervalMs = options.pollIntervalMs ?? DEFAULT_CLOCK_POLL_INTERVAL_MS;
  }

  start(): boolean {
    if (this.running || this.observer !== null) return false;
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
    } catch (cause) {
      this.running = false;
      this.observer = null;
      throw cause;
    }

    this.readAndAcceptSnapshot(true);
    this.scheduleNextTick();
    return true;
  }

  stop(): void {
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

  private markDirty(): void {
    if (!this.running) return;
    this.readAndAcceptSnapshot(false);
  }

  private scheduleNextTick(): void {
    if (!this.running) return;
    if (this.timerHandle !== null) {
      this.runtime.cancel(this.timerHandle);
    }
    this.timerHandle = this.runtime.schedule(
      () => this.onPollTick(),
      this.pollIntervalMs,
    );
  }

  private onPollTick(): void {
    this.timerHandle = null;
    if (!this.running) return;
    this.readAndAcceptSnapshot(false);
    this.scheduleNextTick();
  }

  private readAndAcceptSnapshot(force: boolean): void {
    let snapshot: ClockSnapshot;
    try {
      snapshot = this.readSnapshot(this.runtime.now());
    } catch (cause) {
      reportError(this.logger, "Clock snapshot read failed", cause);
      return;
    }

    if (!force && this.snapshot !== null && sameClockSnapshot(this.snapshot, snapshot)) {
      return;
    }
    this.snapshot = snapshot;
    try {
      this.onSnapshot(snapshot);
    } catch (cause) {
      reportError(this.logger, "Clock snapshot handler failed", cause);
    }
  }
}
