import assert from "node:assert/strict";
import test from "node:test";

import {
  MoveHistoryObserver,
} from "../src/chesscom/moveHistoryObserver.js";
import type { MoveHistoryObserverSnapshot } from "../src/chesscom/moveHistoryReader.js";
import type { MutationObserverFactory } from "../src/chesscom/moveObserver.js";
import type { Logger } from "../src/diagnostics/logger.js";
import type { MoveHistoryStatus } from "../src/chess/moveHistoryTypes.js";

class HistoryObserverRuntime {
  private nextHandle = 1;
  nowMs = 1;
  readonly scheduledDelays: number[] = [];
  private readonly jobs = new Map<number, () => void>();

  now(): number { return this.nowMs++; }

  schedule(callback: () => void, delayMs: number): unknown {
    const handle = this.nextHandle++;
    this.scheduledDelays.push(delayMs);
    this.jobs.set(handle, callback);
    return handle;
  }

  cancel(handle: unknown): void {
    if (typeof handle === "number") this.jobs.delete(handle);
  }

  flush(): void {
    const callbacks = [...this.jobs.values()];
    this.jobs.clear();
    for (const callback of callbacks) callback();
  }
}

class SilentLogger implements Logger {
  debug(_message: string): void {}
  info(_message: string): void {}
  warn(_message: string): void {}
  error(_message: string): void {}
}

function requireDirtyCallback(callback: (() => void) | null): () => void {
  if (callback === null) throw new Error("observer callback missing");
  return callback;
}

function moveHistorySnapshot(
  status: MoveHistoryStatus,
  timestamp: number,
  plies: readonly string[] = [],
): MoveHistoryObserverSnapshot {
  return {
    status,
    completeFromStart: status === "history-ready" || status === "history-empty",
    reason: status === "history-ready"
      ? null
      : status === "history-empty"
        ? "no-moves-observed"
        : status === "history-hydrating"
          ? "history-hydrating"
          : "history-malformed",
    source: "chesscom-dom-move-list",
    timestamp,
    plies: plies.map((notation, index) => ({
      plyIndex: index + 1,
      moveNumber: Math.floor(index / 2) + 1,
      color: index % 2 === 0 ? "white" : "black",
      notation,
    })),
  };
}

test("coalesces mutation bursts into one logical snapshot notification", () => {
  let onDirty: (() => void) | null = null;
  const observerFactory: MutationObserverFactory = (callback) => {
    onDirty = callback;
    return {
      observe(): void {},
      disconnect(): void {},
    };
  };
  const runtime = new HistoryObserverRuntime();
  let current = moveHistorySnapshot("history-hydrating", 1);
  const notifications: MoveHistoryObserverSnapshot[] = [];
  const observer = new MoveHistoryObserver({
    target: {} as Node & ParentNode,
    observerFactory,
    runtime,
    logger: new SilentLogger(),
    readSnapshot: (timestamp) => ({ ...current, timestamp }),
    onSnapshot: (snapshot) => notifications.push(snapshot),
  });

  assert.equal(observer.start(), true);
  current = moveHistorySnapshot("history-ready", 10, ["d4", "d5"]);
  const firstDirty = requireDirtyCallback(onDirty);
  firstDirty();
  firstDirty();
  firstDirty();
  runtime.flush();
  const secondDirty = requireDirtyCallback(onDirty);
  secondDirty();
  runtime.flush();

  assert.equal(notifications.length, 2);
  assert.equal(notifications[0]?.status, "history-hydrating");
  assert.equal(notifications[1]?.status, "history-ready");
  assert.deepEqual(notifications[1]?.plies.map((ply) => ply.notation), ["d4", "d5"]);
});

test("refresh republishes an unchanged logical history for a new board revision binding", () => {
  let onDirty: (() => void) | null = null;
  const observerFactory: MutationObserverFactory = (callback) => {
    onDirty = callback;
    return {
      observe(): void {},
      disconnect(): void {},
    };
  };
  const runtime = new HistoryObserverRuntime();
  const notifications: MoveHistoryObserverSnapshot[] = [];
  const observer = new MoveHistoryObserver({
    target: {} as Node & ParentNode,
    observerFactory,
    runtime,
    logger: new SilentLogger(),
    readSnapshot: (timestamp) => moveHistorySnapshot("history-ready", timestamp, ["d4", "d5"]),
    onSnapshot: (snapshot) => notifications.push(snapshot),
  });

  observer.start();
  const dirty = requireDirtyCallback(onDirty);
  dirty();
  runtime.flush();
  observer.refresh();

  assert.equal(notifications.length, 2);
  assert.deepEqual(notifications[0]?.plies.map((ply) => ply.notation), ["d4", "d5"]);
  assert.deepEqual(notifications[1]?.plies.map((ply) => ply.notation), ["d4", "d5"]);
  assert.notEqual(notifications[0]?.timestamp, notifications[1]?.timestamp);
});
