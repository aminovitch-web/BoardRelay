import assert from "node:assert/strict";
import test from "node:test";

import {
  ENGINE_HOST_PORT_NAME,
  type EngineHostRuntimeApi,
} from "../src/engine/engineHostProtocol.js";
import { registerEngineHost } from "../src/extension/engineHostBackground.js";
import type {
  EngineAnalysisResult,
  EngineControllerFactory,
  EngineControllerPort,
  EngineLifecycleCallbacks,
  EngineStatus,
} from "../src/engine/engineTypes.js";

class FakePort {
  readonly name: string;
  readonly posted: unknown[] = [];
  disconnected = false;
  private readonly messageListeners = new Set<(message: unknown) => void>();
  private readonly disconnectListeners = new Set<() => void>();

  constructor(name = ENGINE_HOST_PORT_NAME) {
    this.name = name;
  }

  readonly onMessage = {
    addListener: (listener: (message: unknown) => void): void => {
      this.messageListeners.add(listener);
    },
    removeListener: (listener: (message: unknown) => void): void => {
      this.messageListeners.delete(listener);
    },
  };

  readonly onDisconnect = {
    addListener: (listener: () => void): void => {
      this.disconnectListeners.add(listener);
    },
    removeListener: (listener: () => void): void => {
      this.disconnectListeners.delete(listener);
    },
  };

  postMessage(message: unknown): void {
    this.posted.push(message);
  }

  disconnect(): void {
    this.disconnected = true;
  }

  emitMessage(message: unknown): void {
    for (const listener of [...this.messageListeners]) listener(message);
  }

  emitDisconnect(): void {
    for (const listener of [...this.disconnectListeners]) listener();
  }
}

class FakeRuntimeApi implements EngineHostRuntimeApi {
  private readonly connectListeners = new Set<(port: FakePort) => void>();

  readonly runtime = {
    onConnect: {
      addListener: (listener: (port: FakePort) => void): void => {
        this.connectListeners.add(listener);
      },
      removeListener: (listener: (port: FakePort) => void): void => {
        this.connectListeners.delete(listener);
      },
    },
  };

  connectPort(port: FakePort): void {
    for (const listener of [...this.connectListeners]) listener(port);
  }
}

class FakeEngineController implements EngineControllerPort {
  startCalls = 0;
  stopCalls = 0;
  disposeCalls = 0;
  analyzeCalls: string[] = [];
  status: EngineStatus = "idle";
  callbacks: EngineLifecycleCallbacks | null = null;

  getStatus(): EngineStatus {
    return this.status;
  }

  start(): void {
    this.startCalls++;
    this.status = "waiting-uciok";
    this.callbacks?.onStatusChange?.(this.status);
  }

  analyze(fen: string): void {
    this.analyzeCalls.push(fen);
    this.status = "analyzing";
    this.callbacks?.onStatusChange?.(this.status);
  }

  stop(): void {
    this.stopCalls++;
    this.status = "ready";
    this.callbacks?.onStatusChange?.(this.status);
  }

  dispose(): void {
    this.disposeCalls++;
    this.status = "disposed";
  }
}

function sampleResult(): EngineAnalysisResult {
  return {
    analysisId: "analysis-1",
    positionId: "position-1",
    fen: "fen-1",
    status: "completed",
    depth: 1,
    score: { type: "cp", cp: 10 },
    pv: ["e2e4"],
    bestmove: "e2e4",
    ponder: null,
  };
}

test("registerEngineHost wires a runtime port to a persistent engine controller", () => {
  const runtime = new FakeRuntimeApi();
  const engine = new FakeEngineController();
  const factory: EngineControllerFactory = (callbacks) => {
    engine.callbacks = callbacks;
    return engine;
  };

  assert.equal(registerEngineHost(runtime, factory), true);
  const port = new FakePort();
  runtime.connectPort(port);

  port.emitMessage({ kind: "start" });
  port.emitMessage({ kind: "analyze", fen: "fen-1" });
  port.emitMessage({ kind: "stop" });

  engine.callbacks?.onResult(sampleResult());
  const error = new Error("boom");
  engine.callbacks?.onError(error);

  assert.equal(engine.startCalls, 1);
  assert.deepEqual(engine.analyzeCalls, ["fen-1"]);
  assert.equal(engine.stopCalls, 1);
  assert.deepEqual(port.posted, [
    { kind: "status", status: "waiting-uciok" },
    { kind: "status", status: "analyzing" },
    { kind: "status", status: "ready" },
    { kind: "result", result: sampleResult() },
    { kind: "error", message: "boom", stack: error.stack ?? null },
  ]);
});

test("registerEngineHost ignores unrelated ports and disposes on disconnect", () => {
  const runtime = new FakeRuntimeApi();
  const engine = new FakeEngineController();
  const factory: EngineControllerFactory = (callbacks) => {
    engine.callbacks = callbacks;
    return engine;
  };

  registerEngineHost(runtime, factory);
  runtime.connectPort(new FakePort("unrelated"));
  assert.equal(engine.callbacks, null);

  const port = new FakePort();
  runtime.connectPort(port);
  port.emitDisconnect();

  assert.equal(engine.disposeCalls, 1);
});
