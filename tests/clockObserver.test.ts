import assert from "node:assert/strict";
import test from "node:test";

import {
  ClockObserver,
  DEFAULT_CLOCK_POLL_INTERVAL_MS,
} from "../src/chesscom/clockObserver.js";
import type { ClockSnapshot } from "../src/chesscom/clockReader.js";
import type { Logger } from "../src/diagnostics/logger.js";
import type {
  MoveObserverRuntime,
  MutationObserverFactory,
  MutationObserverPort,
} from "../src/chesscom/moveObserver.js";

class ManualRuntime implements MoveObserverRuntime {
  private nextHandle = 1;
  private readonly jobs = new Map<number, () => void>();
  nowValue = 1;

  now(): number { return this.nowValue++; }

  schedule(callback: () => void, _delayMs: number): unknown {
    const handle = this.nextHandle++;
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

  get pendingJobsCount(): number {
    return this.jobs.size;
  }
}

class SilentLogger implements Logger {
  readonly errors: string[] = [];
  debug(_message: string): void {}
  info(_message: string): void {}
  warn(_message: string): void {}
  error(message: string): void { this.errors.push(message); }
}

function observerHarness(): {
  readonly factory: MutationObserverFactory;
  dirty(): void;
  readonly disconnectCalls: number;
  readonly options: MutationObserverInit | null;
} {
  let onDirty: (() => void) | null = null;
  let disconnectCalls = 0;
  let options: MutationObserverInit | null = null;

  return {
    factory(callback): MutationObserverPort {
      onDirty = callback;
      return {
        observe(_target, receivedOptions): void {
          options = receivedOptions;
        },
        disconnect(): void {
          disconnectCalls++;
        },
      };
    },
    dirty(): void {
      if (onDirty === null) throw new Error("observer not started");
      onDirty();
    },
    get disconnectCalls(): number { return disconnectCalls; },
    get options(): MutationObserverInit | null { return options; },
  };
}

test("observes live clock mutations and republishes only changed snapshots", () => {
  const runtime = new ManualRuntime();
  const observer = observerHarness();
  const snapshots: ClockSnapshot[] = [];
  const states: ClockSnapshot[] = [
    { white: "10:00", black: "09:59", activeColor: "black", timestamp: 1 },
    { white: "10:00", black: "09:58", activeColor: "black", timestamp: 2 },
    { white: "10:00", black: "09:58", activeColor: "black", timestamp: 3 },
  ];
  let index = 0;
  const clockObserver = new ClockObserver({
    target: {} as Node & ParentNode,
    readSnapshot: () => states[index++] ?? states.at(-1)!,
    observerFactory: observer.factory,
    runtime,
    logger: new SilentLogger(),
    onSnapshot: (snapshot: ClockSnapshot) => snapshots.push(snapshot),
  });

  assert.equal(clockObserver.start(), true);
  observer.dirty();
  runtime.flush();
  observer.dirty();
  runtime.flush();

  assert.deepEqual(snapshots.map((snapshot) => snapshot.black), ["09:59", "09:58"]);
  assert.deepEqual(observer.options, {
    attributes: true,
    attributeFilter: ["class"],
    characterData: true,
    childList: true,
    subtree: true,
  });
});

test("periodic timer ticks emit successive active clock countdowns during the same turn without DOM mutations", () => {
  const runtime = new ManualRuntime();
  const observer = observerHarness();
  const snapshots: ClockSnapshot[] = [];
  const countdown: ClockSnapshot[] = [
    { white: "08:35", black: "09:46", activeColor: "white", timestamp: 100 },
    { white: "08:34", black: "09:46", activeColor: "white", timestamp: 350 },
    { white: "08:33", black: "09:46", activeColor: "white", timestamp: 600 },
    { white: "08:32", black: "09:46", activeColor: "white", timestamp: 850 },
  ];
  let index = 0;
  const clockObserver = new ClockObserver({
    target: {} as Node & ParentNode,
    readSnapshot: () => countdown[index++] ?? countdown.at(-1)!,
    observerFactory: observer.factory,
    runtime,
    logger: new SilentLogger(),
    onSnapshot: (snapshot: ClockSnapshot) => snapshots.push(snapshot),
  });

  assert.equal(clockObserver.start(), true);
  assert.equal(snapshots.length, 1);
  assert.equal(snapshots[0]?.white, "08:35");

  // Tick 1: 08:34
  runtime.flush();
  assert.equal(snapshots.length, 2);
  assert.equal(snapshots[1]?.white, "08:34");

  // Tick 2: 08:33
  runtime.flush();
  assert.equal(snapshots.length, 3);
  assert.equal(snapshots[2]?.white, "08:33");

  // Tick 3: 08:32
  runtime.flush();
  assert.equal(snapshots.length, 4);
  assert.equal(snapshots[3]?.white, "08:32");

  // Inactive clock (black) did not change
  for (const s of snapshots) {
    assert.equal(s.black, "09:46");
    assert.equal(s.activeColor, "white");
  }
});

test("duplicate unchanged readings do not emit duplicate snapshots during periodic polling", () => {
  const runtime = new ManualRuntime();
  const observer = observerHarness();
  const snapshots: ClockSnapshot[] = [];
  const current: ClockSnapshot = {
    white: "08:34",
    black: "09:46",
    activeColor: "white",
    timestamp: 10,
  };
  const clockObserver = new ClockObserver({
    target: {} as Node & ParentNode,
    readSnapshot: () => current,
    observerFactory: observer.factory,
    runtime,
    logger: new SilentLogger(),
    onSnapshot: (snapshot: ClockSnapshot) => snapshots.push(snapshot),
  });

  clockObserver.start();
  assert.equal(snapshots.length, 1);

  // Multiple ticks where clock has not changed second yet
  runtime.flush();
  runtime.flush();
  runtime.flush();

  assert.equal(snapshots.length, 1);
});

test("turn change switches active color and emits immediately via DOM mutation or tick", () => {
  const runtime = new ManualRuntime();
  const observer = observerHarness();
  const snapshots: ClockSnapshot[] = [];
  let current: ClockSnapshot = {
    white: "08:30",
    black: "09:46",
    activeColor: "white",
    timestamp: 100,
  };
  const clockObserver = new ClockObserver({
    target: {} as Node & ParentNode,
    readSnapshot: () => current,
    observerFactory: observer.factory,
    runtime,
    logger: new SilentLogger(),
    onSnapshot: (snapshot: ClockSnapshot) => snapshots.push(snapshot),
  });

  clockObserver.start();
  assert.equal(snapshots.length, 1);
  assert.equal(snapshots[0]?.activeColor, "white");

  // White makes move -> Black is now active
  current = {
    white: "08:30",
    black: "09:46",
    activeColor: "black",
    timestamp: 200,
  };
  observer.dirty();
  assert.equal(snapshots.length, 2);
  assert.equal(snapshots[1]?.activeColor, "black");
});

test("stop disconnects the clock observer and cancels pending work", () => {
  const runtime = new ManualRuntime();
  const observer = observerHarness();
  const snapshots: ClockSnapshot[] = [];
  const clockObserver = new ClockObserver({
    target: {} as Node & ParentNode,
    readSnapshot: (timestamp: number) => ({
      white: "10:00",
      black: "09:59",
      activeColor: "black",
      timestamp,
    }),
    observerFactory: observer.factory,
    runtime,
    logger: new SilentLogger(),
    onSnapshot: (snapshot: ClockSnapshot) => snapshots.push(snapshot),
  });

  clockObserver.start();
  observer.dirty();
  clockObserver.stop();
  runtime.flush();

  assert.equal(observer.disconnectCalls, 1);
  assert.equal(runtime.pendingJobsCount, 0);
  assert.equal(snapshots.length, 1);
});

test("start is idempotent and does not create duplicate observers or timers", () => {
  const runtime = new ManualRuntime();
  const observer = observerHarness();
  const snapshots: ClockSnapshot[] = [];
  const clockObserver = new ClockObserver({
    target: {} as Node & ParentNode,
    readSnapshot: (timestamp: number) => ({
      white: "10:00",
      black: "09:59",
      activeColor: "black",
      timestamp,
    }),
    observerFactory: observer.factory,
    runtime,
    logger: new SilentLogger(),
    onSnapshot: (snapshot: ClockSnapshot) => snapshots.push(snapshot),
  });

  assert.equal(clockObserver.start(), true);
  assert.equal(clockObserver.start(), false);
  assert.equal(snapshots.length, 1);
  assert.equal(runtime.pendingJobsCount, 1);
});

test("isolates readSnapshot failure and continues polling on subsequent ticks", () => {
  const runtime = new ManualRuntime();
  const observer = observerHarness();
  const logger = new SilentLogger();
  const snapshots: ClockSnapshot[] = [];
  let shouldThrow = true;
  const clockObserver = new ClockObserver({
    target: {} as Node & ParentNode,
    readSnapshot: (timestamp: number) => {
      if (shouldThrow) throw new Error("read failure");
      return {
        white: "05:00",
        black: "04:59",
        activeColor: "black",
        timestamp,
      };
    },
    observerFactory: observer.factory,
    runtime,
    logger,
    onSnapshot: (snapshot: ClockSnapshot) => snapshots.push(snapshot),
  });

  clockObserver.start();
  assert.equal(snapshots.length, 0);
  assert.ok(logger.errors.some((msg) => msg.includes("Clock snapshot read failed")));

  shouldThrow = false;
  runtime.flush();
  assert.equal(snapshots.length, 1);
  assert.equal(snapshots[0]?.black, "04:59");
});
