import assert from "node:assert/strict";
import test from "node:test";

import type { BoardReadResult } from "../src/chesscom/boardReader.js";
import {
  DEFAULT_BOARD_STABILIZATION_MS,
  MoveObserver,
  type MoveObserverRuntime,
  type MutationObserverFactory,
  type MutationObserverPort,
} from "../src/chesscom/moveObserver.js";
import type { Logger } from "../src/diagnostics/logger.js";
import { createBoardSnapshot } from "../src/game/boardSnapshot.js";
import type { LogicalMoveEvent, PieceState } from "../src/game/types.js";

const wp = (square: PieceState["square"]): PieceState => ({ color: "white", type: "pawn", square });
const bp = (square: PieceState["square"]): PieceState => ({ color: "black", type: "pawn", square });
const wn = (square: PieceState["square"]): PieceState => ({ color: "white", type: "knight", square });
const wr = (square: PieceState["square"]): PieceState => ({ color: "white", type: "rook", square });
const wk = (square: PieceState["square"]): PieceState => ({ color: "white", type: "king", square });

function relocatePiece(
  position: readonly PieceState[],
  from: PieceState["square"],
  to: PieceState["square"],
): PieceState[] {
  return position.map((piece) => piece.square === from ? { ...piece, square: to } : piece);
}

function removePiece(
  position: readonly PieceState[],
  square: PieceState["square"],
): PieceState[] {
  return position.filter((piece) => piece.square !== square);
}

function standardCaptureSequence(): readonly PieceState[][] {
  const pieces: PieceState[] = [];
  const backRank = ["rook", "knight", "bishop", "queen", "king", "bishop", "knight", "rook"] as const;
  const files = ["a", "b", "c", "d", "e", "f", "g", "h"] as const;
  for (const [index, file] of files.entries()) {
    const type = backRank[index];
    if (type === undefined) throw new Error("invalid back rank fixture");
    pieces.push({ color: "white", type, square: `${file}1` });
    pieces.push({ color: "white", type: "pawn", square: `${file}2` });
    pieces.push({ color: "black", type: "pawn", square: `${file}7` });
    pieces.push({ color: "black", type, square: `${file}8` });
  }
  let position32 = relocatePiece(pieces, "e2", "e4");
  position32 = relocatePiece(position32, "c2", "c4");
  position32 = relocatePiece(position32, "f2", "f4");
  position32 = relocatePiece(position32, "d7", "d5");
  position32 = relocatePiece(position32, "b7", "b5");
  position32 = relocatePiece(position32, "e7", "e5");
  const position31 = relocatePiece(removePiece(position32, "d5"), "e4", "d5");
  const position30 = relocatePiece(removePiece(position31, "c4"), "b5", "c4");
  const position29 = relocatePiece(removePiece(position30, "f4"), "e5", "f4");
  return [position32, position31, position30, position29];
}

function success(pieces: readonly PieceState[], timestamp = 1): BoardReadResult {
  return { kind: "success", snapshot: createBoardSnapshot(pieces, timestamp) };
}

class ManualRuntime implements MoveObserverRuntime {
  nowValue = 100;
  scheduledDelays: number[] = [];
  cancelled = 0;
  private nextHandle = 1;
  private jobs = new Map<number, () => void>();

  now(): number {
    return this.nowValue++;
  }

  schedule(callback: () => void, delayMs: number): unknown {
    const handle = this.nextHandle++;
    this.jobs.set(handle, callback);
    this.scheduledDelays.push(delayMs);
    return handle;
  }

  cancel(handle: unknown): void {
    if (typeof handle === "number" && this.jobs.delete(handle)) this.cancelled++;
  }

  get pendingCount(): number {
    return this.jobs.size;
  }

  flush(): void {
    const jobs = [...this.jobs.values()];
    this.jobs.clear();
    for (const job of jobs) job();
  }
}

class VirtualTimeRuntime implements MoveObserverRuntime {
  private timeMs = 0;
  private nextHandle = 1;
  private readonly jobs = new Map<number, { readonly dueMs: number; readonly callback: () => void }>();

  now(): number {
    return this.timeMs;
  }

  schedule(callback: () => void, delayMs: number): unknown {
    const handle = this.nextHandle++;
    this.jobs.set(handle, { dueMs: this.timeMs + delayMs, callback });
    return handle;
  }

  cancel(handle: unknown): void {
    if (typeof handle === "number") this.jobs.delete(handle);
  }

  get pendingCount(): number {
    return this.jobs.size;
  }

  advanceBy(elapsedMs: number): void {
    const targetMs = this.timeMs + elapsedMs;
    while (true) {
      const next = [...this.jobs.entries()]
        .filter(([, job]) => job.dueMs <= targetMs)
        .sort((left, right) => left[1].dueMs - right[1].dueMs || left[0] - right[0])[0];
      if (next === undefined) break;
      const [handle, job] = next;
      this.timeMs = job.dueMs;
      this.jobs.delete(handle);
      job.callback();
    }
    this.timeMs = targetMs;
  }
}

class CapturingLogger implements Logger {
  readonly debugMessages: string[] = [];
  readonly infoMessages: string[] = [];
  readonly warnMessages: string[] = [];
  readonly errorMessages: string[] = [];

  debug(message: string): void { this.debugMessages.push(message); }
  info(message: string): void { this.infoMessages.push(message); }
  warn(message: string): void { this.warnMessages.push(message); }
  error(message: string): void { this.errorMessages.push(message); }
}

interface ObserverHarness {
  readonly factory: MutationObserverFactory;
  dirty(): void;
  readonly options: MutationObserverInit | null;
  readonly disconnected: boolean;
}

function observerHarness(): ObserverHarness {
  let onDirty: (() => void) | null = null;
  let options: MutationObserverInit | null = null;
  let disconnected = false;
  const port: MutationObserverPort = {
    observe(_target, received): void { options = received; },
    disconnect(): void { disconnected = true; },
  };
  return {
    factory(callback): MutationObserverPort {
      onDirty = callback;
      return port;
    },
    dirty(): void {
      if (onDirty === null) throw new Error("observer not started");
      onDirty();
    },
    get options(): MutationObserverInit | null { return options; },
    get disconnected(): boolean { return disconnected; },
  };
}

function queuedReader(results: readonly BoardReadResult[]): {
  readonly read: (timestamp: number) => BoardReadResult;
  readonly calls: () => number;
} {
  let index = 0;
  return {
    read(timestamp): BoardReadResult {
      const result = results[index++];
      if (result === undefined) throw new Error(`unexpected board read at ${timestamp}`);
      return result;
    },
    calls: () => index,
  };
}

test("forces stable reads during continuous mutation noise", () => {
  const runtime = new VirtualTimeRuntime();
  const mutation = observerHarness();
  const readTimes: number[] = [];
  const observer = new MoveObserver({
    target: {} as Node,
    readSnapshot: (timestamp) => {
      readTimes.push(timestamp);
      return success([wp("d2")], timestamp);
    },
    observerFactory: mutation.factory,
    runtime,
    logger: new CapturingLogger(),
    onMove: () => undefined,
  });

  observer.start();
  for (let index = 0; index < 20; index++) {
    mutation.dirty();
    runtime.advanceBy(25);
  }

  assert.deepEqual(readTimes, [0, 250, 500]);
});

test("keeps the short debounce and does not read again at maxWait", () => {
  const runtime = new VirtualTimeRuntime();
  const mutation = observerHarness();
  const readTimes: number[] = [];
  const observer = new MoveObserver({
    target: {} as Node,
    readSnapshot: (timestamp) => {
      readTimes.push(timestamp);
      return success([wp("d2")], timestamp);
    },
    observerFactory: mutation.factory,
    runtime,
    logger: new CapturingLogger(),
    onMove: () => undefined,
  });

  observer.start();
  mutation.dirty();
  runtime.advanceBy(25);
  mutation.dirty();
  runtime.advanceBy(49);
  assert.deepEqual(readTimes, [0]);
  runtime.advanceBy(1);
  assert.deepEqual(readTimes, [0, 75]);
  runtime.advanceBy(175);
  assert.deepEqual(readTimes, [0, 75]);
});

for (const reason of ["dragging", "duplicate-square"] as const) {
  test(`retries ${reason} and adopts a stable board without another mutation`, () => {
    const runtime = new VirtualTimeRuntime();
    const mutation = observerHarness();
    const reader = queuedReader([
      success([wp("d2")], 0),
      { kind: "not-ready", reason },
      success([wp("d4")], 100),
    ]);
    const events: LogicalMoveEvent[] = [];
    const observer = new MoveObserver({
      target: {} as Node,
      readSnapshot: reader.read,
      observerFactory: mutation.factory,
      runtime,
      logger: new CapturingLogger(),
      onMove: (event) => events.push(event),
    });

    observer.start();
    mutation.dirty();
    runtime.advanceBy(50);
    assert.deepEqual(observer.getSnapshot()?.pieces, [wp("d2")]);
    runtime.advanceBy(50);

    assert.equal(reader.calls(), 3);
    assert.deepEqual(observer.getSnapshot()?.pieces, [wp("d4")]);
    assert.deepEqual(events, [
      { kind: "move", color: "white", piece: "pawn", from: "d2", to: "d4" },
    ]);
  });
}

test("stops retrying after three transient retries", () => {
  const runtime = new VirtualTimeRuntime();
  const mutation = observerHarness();
  const readTimes: number[] = [];
  let firstRead = true;
  const logger = new CapturingLogger();
  const observer = new MoveObserver({
    target: {} as Node,
    readSnapshot: (timestamp) => {
      readTimes.push(timestamp);
      if (firstRead) {
        firstRead = false;
        return success([wp("d2")], timestamp);
      }
      return { kind: "not-ready", reason: "dragging" };
    },
    observerFactory: mutation.factory,
    runtime,
    logger,
    onMove: () => undefined,
  });

  observer.start();
  mutation.dirty();
  runtime.advanceBy(200);

  assert.deepEqual(readTimes, [0, 50, 100, 150, 200]);
  assert.equal(runtime.pendingCount, 0);
  assert.ok(logger.debugMessages.includes(
    "Board snapshot retry exhausted: attempts=3, lastReason=dragging",
  ));
  runtime.advanceBy(600_000);
  assert.deepEqual(readTimes, [0, 50, 100, 150, 200]);
});

test("bounds retries when the initial board stays transient without any mutation", () => {
  const runtime = new VirtualTimeRuntime();
  const mutation = observerHarness();
  const readTimes: number[] = [];
  const logger = new CapturingLogger();
  const observer = new MoveObserver({
    target: {} as Node,
    readSnapshot: (timestamp) => {
      readTimes.push(timestamp);
      return { kind: "not-ready", reason: "dragging" };
    },
    observerFactory: mutation.factory,
    runtime,
    logger,
    onMove: () => undefined,
  });

  observer.start();
  runtime.advanceBy(150);

  assert.deepEqual(readTimes, [0, 50, 100, 150]);
  assert.equal(runtime.pendingCount, 0);
  assert.ok(logger.debugMessages.includes(
    "Board snapshot retry exhausted: attempts=3, lastReason=dragging",
  ));
  runtime.advanceBy(600_000);
  assert.deepEqual(readTimes, [0, 50, 100, 150]);
});

test("debounces mutation bursts and emits one quiet move from stable snapshots", () => {
  const runtime = new ManualRuntime();
  const mutation = observerHarness();
  const reader = queuedReader([success([wp("d2")]), success([wp("d4")])]);
  const events: LogicalMoveEvent[] = [];
  const synchronized: PieceState[][] = [];
  const logger = new CapturingLogger();
  const observer = new MoveObserver({
    target: {} as Node,
    readSnapshot: reader.read,
    observerFactory: mutation.factory,
    runtime,
    logger,
    onMove: (event) => events.push(event),
    onSnapshot: (snapshot) => synchronized.push([...snapshot.pieces]),
  });

  observer.start();
  mutation.dirty();
  mutation.dirty();
  mutation.dirty();

  assert.equal(runtime.pendingCount, 1);
  assert.equal(runtime.cancelled, 2);
  assert.deepEqual(runtime.scheduledDelays, [
    DEFAULT_BOARD_STABILIZATION_MS,
    DEFAULT_BOARD_STABILIZATION_MS,
    DEFAULT_BOARD_STABILIZATION_MS,
  ]);
  runtime.flush();

  assert.equal(reader.calls(), 2);
  assert.deepEqual(events, [{ kind: "move", color: "white", piece: "pawn", from: "d2", to: "d4" }]);
  assert.deepEqual(synchronized, [[wp("d2")], [wp("d4")]]);
  assert.deepEqual(mutation.options, {
    attributes: true,
    attributeFilter: ["class"],
    childList: true,
    subtree: true,
  });
  assert.ok(logger.infoMessages.includes("Board snapshot synchronized"));
  const moveDiffDiagnostic = [
    "Board diff",
    "Previous: white=1 black=0 total=1",
    "Current: white=1 black=0 total=1",
    "Removed: none",
    "Moved: white pawn d2 -> d4",
    "Added: none",
    "Classification: move",
  ].join("\n");
  const moveDiagnostic = "Move detected: d2 -> d4; pieces: white=1 black=0 total=1";
  assert.ok(logger.infoMessages.includes(moveDiffDiagnostic));
  assert.ok(logger.infoMessages.includes(moveDiagnostic));
  assert.ok(
    logger.infoMessages.indexOf(moveDiffDiagnostic) < logger.infoMessages.indexOf(moveDiagnostic),
  );
  assert.deepEqual(logger.debugMessages.filter((message) => (
    message.startsWith("Board mutation observed:")
  )), [
    "Board mutation observed: batch=1",
    "Board mutation observed: batch=2",
    "Board mutation observed: batch=3",
  ]);
  assert.ok(logger.debugMessages.includes(
    "Board snapshot read: attempt=1, batch=initial, result=stable",
  ));
  assert.ok(logger.debugMessages.includes(
    "Board snapshot read: attempt=2, batch=3, result=stable",
  ));
});

test("isolates a throwing move handler and still publishes the adopted snapshot", () => {
  const runtime = new ManualRuntime();
  const mutation = observerHarness();
  const reader = queuedReader([success([wp("d2")]), success([wp("d4")])]);
  const synchronized: PieceState[][] = [];
  const logger = new CapturingLogger();
  const observer = new MoveObserver({
    target: {} as Node,
    readSnapshot: reader.read,
    observerFactory: mutation.factory,
    runtime,
    logger,
    onMove: () => { throw new Error("move boom"); },
    onSnapshot: (snapshot) => synchronized.push([...snapshot.pieces]),
  });

  observer.start();
  mutation.dirty();

  assert.doesNotThrow(() => runtime.flush());
  assert.deepEqual(synchronized, [[wp("d2")], [wp("d4")]]);
  assert.ok(logger.errorMessages.includes("Move handler failed: move boom"));
});

test("dragging never replaces the stable baseline", () => {
  const runtime = new ManualRuntime();
  const mutation = observerHarness();
  const reader = queuedReader([
    success([wp("d2")]),
    { kind: "not-ready", reason: "dragging" },
    success([wp("d4")]),
  ]);
  const events: LogicalMoveEvent[] = [];
  const observer = new MoveObserver({
    target: {} as Node,
    readSnapshot: reader.read,
    observerFactory: mutation.factory,
    runtime,
    logger: new CapturingLogger(),
    onMove: (event) => events.push(event),
  });

  observer.start();
  mutation.dirty();
  runtime.flush();
  assert.equal(events.length, 0);
  assert.deepEqual(observer.getSnapshot()?.pieces, [wp("d2")]);

  mutation.dirty();
  runtime.flush();
  assert.deepEqual(events, [{ kind: "move", color: "white", piece: "pawn", from: "d2", to: "d4" }]);
});

test("publishes the first stable snapshot after an initially transient board", () => {
  const runtime = new ManualRuntime();
  const mutation = observerHarness();
  const reader = queuedReader([
    { kind: "not-ready", reason: "dragging" },
    success([wp("d2")]),
  ]);
  const synchronized: PieceState[][] = [];
  const observer = new MoveObserver({
    target: {} as Node,
    readSnapshot: reader.read,
    observerFactory: mutation.factory,
    runtime,
    logger: new CapturingLogger(),
    onMove: () => undefined,
    onSnapshot: (snapshot) => synchronized.push([...snapshot.pieces]),
  });

  observer.start();
  assert.deepEqual(synchronized, []);

  mutation.dirty();
  runtime.flush();

  assert.deepEqual(synchronized, [[wp("d2")]]);
});

test("isolates a throwing snapshot handler during initial synchronization", () => {
  const runtime = new ManualRuntime();
  const mutation = observerHarness();
  const logger = new CapturingLogger();
  const observer = new MoveObserver({
    target: {} as Node,
    readSnapshot: queuedReader([success([wp("d2")])]).read,
    observerFactory: mutation.factory,
    runtime,
    logger,
    onMove: () => undefined,
    onSnapshot: () => { throw new Error("snapshot boom"); },
  });

  assert.doesNotThrow(() => observer.start());
  assert.ok(logger.errorMessages.includes("Snapshot handler failed: snapshot boom"));
});

test("logical visual noise emits no event", () => {
  const runtime = new ManualRuntime();
  const mutation = observerHarness();
  const reader = queuedReader([success([wp("d2")]), success([wp("d2")], 2)]);
  const events: LogicalMoveEvent[] = [];
  const synchronized: PieceState[][] = [];
  const observer = new MoveObserver({
    target: {} as Node,
    readSnapshot: reader.read,
    observerFactory: mutation.factory,
    runtime,
    logger: new CapturingLogger(),
    onMove: (event) => events.push(event),
    onSnapshot: (snapshot) => synchronized.push([...snapshot.pieces]),
  });

  observer.start();
  mutation.dirty();
  runtime.flush();
  assert.deepEqual(events, []);
  assert.deepEqual(synchronized, [[wp("d2")], [wp("d2")]]);
});

test("emits the confirmed capture once", () => {
  const runtime = new ManualRuntime();
  const mutation = observerHarness();
  const reader = queuedReader([success([wn("d5"), bp("e6")]), success([bp("d5")])]);
  const events: LogicalMoveEvent[] = [];
  const synchronized: PieceState[][] = [];
  const logger = new CapturingLogger();
  const observer = new MoveObserver({
    target: {} as Node,
    readSnapshot: reader.read,
    observerFactory: mutation.factory,
    runtime,
    logger,
    onMove: (event) => events.push(event),
    onSnapshot: (snapshot) => synchronized.push([...snapshot.pieces]),
  });

  observer.start();
  mutation.dirty();
  runtime.flush();

  assert.equal(events[0]?.kind, "capture");
  assert.deepEqual(synchronized, [
    [wn("d5"), bp("e6")].sort((a, b) => a.square.localeCompare(b.square)),
    [bp("d5")],
  ]);
  const captureDiffDiagnostic = [
    "Board diff",
    "Previous: white=1 black=1 total=2",
    "Current: white=0 black=1 total=1",
    "Removed: white knight d5",
    "Moved: black pawn e6 -> d5",
    "Added: none",
    "Classification: capture",
  ].join("\n");
  const captureDiagnostic = "Capture detected: e6xd5; captured: white knight; pieces: white=0 black=1 total=1";
  assert.ok(logger.infoMessages.includes(captureDiffDiagnostic));
  assert.ok(logger.infoMessages.includes(captureDiagnostic));
  assert.ok(
    logger.infoMessages.indexOf(captureDiffDiagnostic)
      < logger.infoMessages.indexOf(captureDiagnostic),
  );
});

test("reports a failed snapshot read and recovers on the next mutation", () => {
  const runtime = new ManualRuntime();
  const mutation = observerHarness();
  const logger = new CapturingLogger();
  const results = [success([wp("d2")]), success([wp("d4")], 3)];
  let calls = 0;
  const events: LogicalMoveEvent[] = [];
  const observer = new MoveObserver({
    target: {} as Node,
    readSnapshot: () => {
      calls++;
      if (calls === 2) throw new Error("read boom");
      const result = results[calls === 1 ? 0 : 1];
      if (result === undefined) throw new Error("unexpected read");
      return result;
    },
    observerFactory: mutation.factory,
    runtime,
    logger,
    onMove: (event) => events.push(event),
  });

  observer.start();
  mutation.dirty();
  assert.doesNotThrow(() => runtime.flush());
  assert.ok(logger.errorMessages.includes(
    "Board snapshot read failed: attempt=2, batch=1: read boom",
  ));

  mutation.dirty();
  runtime.flush();
  assert.deepEqual(events, [
    { kind: "move", color: "white", piece: "pawn", from: "d2", to: "d4" },
  ]);
  assert.ok(logger.debugMessages.includes(
    "Board snapshot read: attempt=3, batch=2, result=stable",
  ));
});

test("continues through three successive captures from 32 to 29 pieces", () => {
  const runtime = new ManualRuntime();
  const mutation = observerHarness();
  const positions = standardCaptureSequence();
  const reader = queuedReader(positions.map((pieces, index) => success(pieces, index + 1)));
  const events: LogicalMoveEvent[] = [];
  const synchronizedCounts: number[] = [];
  const observer = new MoveObserver({
    target: {} as Node,
    readSnapshot: reader.read,
    observerFactory: mutation.factory,
    runtime,
    logger: new CapturingLogger(),
    onMove: (event) => events.push(event),
    onSnapshot: (snapshot) => synchronizedCounts.push(snapshot.pieces.length),
  });

  observer.start();
  for (let index = 0; index < 3; index++) {
    mutation.dirty();
    runtime.flush();
  }

  assert.deepEqual(events.map((event) => event.kind), ["capture", "capture", "capture"]);
  assert.deepEqual(synchronizedCounts, [32, 31, 30, 29]);
  assert.equal(reader.calls(), 4);
  assert.equal(observer.getSnapshot()?.pieces.length, 29);
});

test("tracks 32 to 32 to 32 to 31 to 31 to 30 without losing the baseline", () => {
  const runtime = new ManualRuntime();
  const mutation = observerHarness();
  const [position32] = standardCaptureSequence();
  assert.notEqual(position32, undefined);
  const startingPosition = position32 ?? [];
  const position32WhiteMove = relocatePiece(startingPosition, "g1", "f3");
  const position32BlackMove = relocatePiece(position32WhiteMove, "b8", "c6");
  const position31Capture = relocatePiece(
    removePiece(position32BlackMove, "d5"),
    "e4",
    "d5",
  );
  const position31QuietMove = relocatePiece(position31Capture, "g8", "f6");
  const position30Capture = relocatePiece(
    removePiece(position31QuietMove, "f4"),
    "e5",
    "f4",
  );
  const positions = [
    startingPosition,
    position32WhiteMove,
    position32BlackMove,
    position31Capture,
    position31QuietMove,
    position30Capture,
  ];
  const reader = queuedReader(positions.map((pieces, index) => success(pieces, index + 1)));
  const events: LogicalMoveEvent[] = [];
  const resynchronizedCounts: number[] = [];
  const synchronizedCounts: number[] = [];
  const observer = new MoveObserver({
    target: {} as Node,
    readSnapshot: reader.read,
    observerFactory: mutation.factory,
    runtime,
    logger: new CapturingLogger(),
    onMove: (event) => events.push(event),
    onResync: (snapshot) => resynchronizedCounts.push(snapshot.pieces.length),
    onSnapshot: (snapshot) => synchronizedCounts.push(snapshot.pieces.length),
  });

  observer.start();
  for (let index = 1; index < positions.length; index++) {
    mutation.dirty();
    runtime.flush();
  }

  assert.deepEqual(synchronizedCounts, [32, 32, 32, 31, 31, 30]);
  assert.deepEqual(resynchronizedCounts, []);
  assert.deepEqual(events, [
    { kind: "move", color: "white", piece: "knight", from: "g1", to: "f3" },
    { kind: "move", color: "black", piece: "knight", from: "b8", to: "c6" },
    {
      kind: "capture",
      color: "white",
      piece: "pawn",
      from: "e4",
      to: "d5",
      captured: { color: "black", piece: "pawn", square: "d5" },
    },
    { kind: "move", color: "black", piece: "knight", from: "g8", to: "f6" },
    {
      kind: "capture",
      color: "black",
      piece: "pawn",
      from: "e5",
      to: "f4",
      captured: { color: "white", piece: "pawn", square: "f4" },
    },
  ]);
  assert.equal(reader.calls(), 6);
  assert.equal(observer.getSnapshot()?.pieces.length, 30);
});

test("adopts a massive 32 to 30 transition through one full resync", () => {
  const runtime = new ManualRuntime();
  const mutation = observerHarness();
  const [position32, , position30] = standardCaptureSequence();
  assert.notEqual(position32, undefined);
  assert.notEqual(position30, undefined);
  const position30QuietMove = relocatePiece(position30 ?? [], "g1", "f3");
  const reader = queuedReader([
    success(position32 ?? []),
    success(position30 ?? [], 2),
    success(position30QuietMove, 3),
  ]);
  const events: LogicalMoveEvent[] = [];
  const resyncs: { readonly count: number; readonly reason: string }[] = [];
  const synchronizedCounts: number[] = [];
  const observer = new MoveObserver({
    target: {} as Node,
    readSnapshot: reader.read,
    observerFactory: mutation.factory,
    runtime,
    logger: new CapturingLogger(),
    onMove: (event) => events.push(event),
    onResync: (snapshot, diff) => resyncs.push({
      count: snapshot.pieces.length,
      reason: diff.reason,
    }),
    onSnapshot: (snapshot) => synchronizedCounts.push(snapshot.pieces.length),
  });

  observer.start();
  mutation.dirty();
  runtime.flush();

  assert.deepEqual(events, []);
  assert.deepEqual(resyncs, [{ count: 30, reason: "ambiguous-transition" }]);
  assert.deepEqual(synchronizedCounts, [32, 30]);
  assert.equal(observer.getSnapshot()?.pieces.length, 30);

  mutation.dirty();
  runtime.flush();

  assert.deepEqual(events, [
    { kind: "move", color: "white", piece: "knight", from: "g1", to: "f3" },
  ]);
  assert.deepEqual(resyncs, [{ count: 30, reason: "ambiguous-transition" }]);
  assert.deepEqual(synchronizedCounts, [32, 30, 30]);
});

test("keeps the same observer active after ten simulated idle minutes", () => {
  const runtime = new VirtualTimeRuntime();
  const mutation = observerHarness();
  const reader = queuedReader([
    success([wp("d2")], 0),
    success([wp("d4")], 600_050),
  ]);
  const events: LogicalMoveEvent[] = [];
  const observer = new MoveObserver({
    target: {} as Node,
    readSnapshot: reader.read,
    observerFactory: mutation.factory,
    runtime,
    logger: new CapturingLogger(),
    onMove: (event) => events.push(event),
  });

  observer.start();
  runtime.advanceBy(600_000);
  assert.equal(reader.calls(), 1);
  mutation.dirty();
  runtime.advanceBy(DEFAULT_BOARD_STABILIZATION_MS);

  assert.equal(reader.calls(), 2);
  assert.deepEqual(events, [
    { kind: "move", color: "white", piece: "pawn", from: "d2", to: "d4" },
  ]);
});

test("keeps the 32-piece baseline through dragging and duplicate-square before capture", () => {
  const runtime = new ManualRuntime();
  const mutation = observerHarness();
  const logger = new CapturingLogger();
  const [position32, position31] = standardCaptureSequence();
  assert.notEqual(position32, undefined);
  assert.notEqual(position31, undefined);
  const reader = queuedReader([
    success(position32 ?? []),
    { kind: "not-ready", reason: "dragging" },
    { kind: "not-ready", reason: "duplicate-square" },
    success(position31 ?? [], 4),
  ]);
  const events: LogicalMoveEvent[] = [];
  const observer = new MoveObserver({
    target: {} as Node,
    readSnapshot: reader.read,
    observerFactory: mutation.factory,
    runtime,
    logger,
    onMove: (event) => events.push(event),
  });

  observer.start();
  mutation.dirty();
  runtime.flush();
  mutation.dirty();
  runtime.flush();
  assert.equal(observer.getSnapshot()?.pieces.length, 32);
  mutation.dirty();
  runtime.flush();

  assert.equal(events.length, 1);
  assert.equal(events[0]?.kind, "capture");
  assert.equal(observer.getSnapshot()?.pieces.length, 31);
  assert.ok(logger.debugMessages.includes(
    "Board snapshot read: attempt=2, batch=1, result=not-ready:dragging",
  ));
  assert.ok(logger.debugMessages.includes(
    "Board snapshot read: attempt=3, batch=2, result=not-ready:duplicate-square",
  ));
  assert.ok(logger.debugMessages.includes(
    "Board snapshot read: attempt=4, batch=3, result=stable",
  ));
});

test("an ambiguous transition resyncs without an event and becomes the new baseline", () => {
  const runtime = new ManualRuntime();
  const mutation = observerHarness();
  const reader = queuedReader([
    success([wk("e1"), wr("h1")]),
    success([wk("g1"), wr("f1")]),
    success([wk("g1"), wr("f2")]),
  ]);
  const events: LogicalMoveEvent[] = [];
  const synchronized: PieceState[][] = [];
  const resyncs: PieceState[][] = [];
  const logger = new CapturingLogger();
  const observer = new MoveObserver({
    target: {} as Node,
    readSnapshot: reader.read,
    observerFactory: mutation.factory,
    runtime,
    logger,
    onMove: (event) => events.push(event),
    onSnapshot: (snapshot) => synchronized.push([...snapshot.pieces]),
    onResync: (snapshot) => resyncs.push([...snapshot.pieces]),
  });

  observer.start();
  mutation.dirty();
  runtime.flush();
  assert.deepEqual(events, []);
  assert.deepEqual(resyncs, [[wk("g1"), wr("f1")].sort((a, b) => a.square.localeCompare(b.square))]);
  assert.deepEqual(synchronized, [
    [wk("e1"), wr("h1")].sort((a, b) => a.square.localeCompare(b.square)),
    [wk("g1"), wr("f1")].sort((a, b) => a.square.localeCompare(b.square)),
  ]);
  assert.ok(logger.warnMessages.includes("Ambiguous DOM transition, full resync performed"));
  assert.ok(logger.infoMessages.some((message) => (
    message.includes("Classification: resync (ambiguous-transition)")
  )));

  mutation.dirty();
  runtime.flush();
  assert.deepEqual(events, [{ kind: "move", color: "white", piece: "rook", from: "f1", to: "f2" }]);
});

test("isolates a throwing resync handler and still publishes the adopted snapshot", () => {
  const runtime = new ManualRuntime();
  const mutation = observerHarness();
  const reader = queuedReader([
    success([wk("e1"), wr("h1")]),
    success([wk("g1"), wr("f1")]),
  ]);
  const synchronized: PieceState[][] = [];
  const logger = new CapturingLogger();
  const observer = new MoveObserver({
    target: {} as Node,
    readSnapshot: reader.read,
    observerFactory: mutation.factory,
    runtime,
    logger,
    onMove: () => undefined,
    onSnapshot: (snapshot) => synchronized.push([...snapshot.pieces]),
    onResync: () => { throw new Error("resync boom"); },
  });

  observer.start();
  mutation.dirty();

  assert.doesNotThrow(() => runtime.flush());
  assert.equal(synchronized.length, 2);
  assert.ok(logger.errorMessages.includes("Resync handler failed: resync boom"));
});

test("stop disconnects the observer and cancels a pending debounce", () => {
  const runtime = new ManualRuntime();
  const mutation = observerHarness();
  const reader = queuedReader([success([wp("d2")])]);
  const observer = new MoveObserver({
    target: {} as Node,
    readSnapshot: reader.read,
    observerFactory: mutation.factory,
    runtime,
    logger: new CapturingLogger(),
    onMove: () => undefined,
  });

  observer.start();
  mutation.dirty();
  observer.stop();

  assert.equal(mutation.disconnected, true);
  assert.equal(runtime.pendingCount, 0);
});

test("stop cancels a pending not-ready retry", () => {
  const runtime = new VirtualTimeRuntime();
  const mutation = observerHarness();
  const readTimes: number[] = [];
  const observer = new MoveObserver({
    target: {} as Node,
    readSnapshot: (timestamp) => {
      readTimes.push(timestamp);
      return { kind: "not-ready", reason: "duplicate-square" };
    },
    observerFactory: mutation.factory,
    runtime,
    logger: new CapturingLogger(),
    onMove: () => undefined,
  });

  observer.start();
  assert.equal(runtime.pendingCount, 1);
  observer.stop();
  runtime.advanceBy(600_000);

  assert.deepEqual(readTimes, [0]);
  assert.equal(runtime.pendingCount, 0);
  assert.equal(mutation.disconnected, true);
});

test("stop cancels a pending debounce even when observer disconnect throws", () => {
  const runtime = new ManualRuntime();
  let dirty = (): void => { throw new Error("observer not started"); };
  let disconnectFails = true;
  let disconnectCalls = 0;
  const observer = new MoveObserver({
    target: {} as Node,
    readSnapshot: queuedReader([success([wp("d2")])]).read,
    observerFactory: (onDirty) => {
      dirty = onDirty;
      return {
        observe: () => undefined,
        disconnect: () => {
          disconnectCalls++;
          if (disconnectFails) throw new Error("disconnect boom");
        },
      };
    },
    runtime,
    logger: new CapturingLogger(),
    onMove: () => undefined,
  });

  observer.start();
  dirty();

  assert.throws(() => observer.stop(), /disconnect boom/);
  assert.equal(runtime.pendingCount, 0);
  disconnectFails = false;
  assert.doesNotThrow(() => observer.stop());
  assert.equal(disconnectCalls, 2);
});
