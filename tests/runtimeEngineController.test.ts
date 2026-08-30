import assert from "node:assert/strict";
import test from "node:test";

import { createRuntimeEngineController } from "../src/engine/runtimeEngineController.js";
import {
  ENGINE_HOST_PORT_NAME,
  type EngineHostEvent,
  type EngineHostRuntimeApi,
} from "../src/engine/engineHostProtocol.js";
import type {
  EngineAnalysisResult,
  EngineStatus,
} from "../src/engine/engineTypes.js";

class FakePort {
  readonly name: string;
  readonly sent: unknown[] = [];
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
    this.sent.push(message);
  }

  disconnect(): void {
    this.disconnected = true;
    for (const listener of [...this.disconnectListeners]) listener();
  }

  emit(message: EngineHostEvent): void {
    for (const listener of [...this.messageListeners]) listener(message);
  }
}

function runtimeHarness(port: FakePort): EngineHostRuntimeApi {
  return {
    runtime: {
      connect(options: { name?: string }): FakePort {
        assert.equal(options.name, ENGINE_HOST_PORT_NAME);
        return port;
      },
    },
  };
}

function sampleResult(
  overrides: Partial<EngineAnalysisResult> = {},
): EngineAnalysisResult {
  return {
    analysisId: "analysis-1",
    positionId: "position-1",
    fen: "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1",
    status: "partial",
    depth: 6,
    score: { type: "cp", cp: 23 },
    pv: ["e7e5", "g1f3"],
    bestmove: null,
    ponder: null,
    ...overrides,
  };
}

test("runtime engine controller sends start/analyze/stop/dispose commands over a persistent port", () => {
  const port = new FakePort();
  const controller = createRuntimeEngineController(
    { onResult: () => undefined, onError: () => undefined },
    runtimeHarness(port),
  );

  controller.start();
  controller.analyze("fen-1");
  controller.stop();
  controller.dispose();

  assert.deepEqual(port.sent, [
    { kind: "start" },
    { kind: "analyze", fen: "fen-1" },
    { kind: "stop" },
    { kind: "dispose" },
  ]);
  assert.equal(port.disconnected, true);
  assert.equal(controller.getStatus(), "disposed");
});

test("runtime engine controller forwards status and result events from the background host", () => {
  const port = new FakePort();
  const results: EngineAnalysisResult[] = [];
  const statuses: EngineStatus[] = [];
  const controller = createRuntimeEngineController({
    onResult: (result: EngineAnalysisResult) => results.push(result),
    onError: () => undefined,
    onStatusChange: (status: EngineStatus) => statuses.push(status),
  }, runtimeHarness(port));

  port.emit({ kind: "status", status: "waiting-uciok" });
  port.emit({ kind: "status", status: "analyzing" });
  port.emit({ kind: "result", result: sampleResult() });

  assert.deepEqual(statuses, ["waiting-uciok", "analyzing"]);
  assert.equal(controller.getStatus(), "analyzing");
  assert.equal(results.length, 1);
  assert.equal(results[0]?.depth, 6);
});

test("runtime engine controller surfaces background errors and disconnects", () => {
  const port = new FakePort();
  const errors: unknown[] = [];
  const statuses: EngineStatus[] = [];
  const controller = createRuntimeEngineController({
    onResult: () => undefined,
    onError: (error: unknown) => errors.push(error),
    onStatusChange: (status: EngineStatus) => statuses.push(status),
  }, runtimeHarness(port));

  port.emit({
    kind: "error",
    message: "worker bootstrap failed",
    stack: "stack-trace",
  });
  port.disconnect();

  assert.equal(controller.getStatus(), "error");
  assert.equal(errors.length, 2);
  assert.match(String(errors[0]), /worker bootstrap failed/);
  assert.match(String(errors[1]), /Engine host disconnected/);
  assert.ok(statuses.includes("error"));
});
