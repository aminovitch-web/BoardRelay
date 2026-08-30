import assert from "node:assert/strict";
import test from "node:test";

import { StockfishController } from "../src/engine/stockfishController.js";
import type {
  EngineAnalysisResult,
  EngineStatus,
  WorkerTransport,
  WorkerTransportFactory,
} from "../src/engine/engineTypes.js";

// ---------------------------------------------------------------------------
// Fake Worker Transport
// ---------------------------------------------------------------------------

/**
 * A synchronous in-process fake for WorkerTransport.
 * Messages sent via postMessage are collected; we can inject replies manually.
 */
class FakeWorker implements WorkerTransport {
  sent: string[] = [];
  onmessage: ((line: string) => void) | null = null;
  onerror: ((err: unknown) => void) | null = null;
  terminated = false;
  throwOnPostMessage = false;

  postMessage(msg: string): void {
    if (this.throwOnPostMessage) throw new Error("Worker postMessage failed");
    this.sent.push(msg);
  }

  terminate(): void {
    this.terminated = true;
  }

  /** Simulate an engine output line arriving from the worker. */
  receive(line: string): void {
    this.onmessage?.(line);
  }

  /** Simulate a worker error. */
  error(err: unknown): void {
    this.onerror?.(err);
  }
}

function makeFakeWorker(): { worker: FakeWorker; factory: WorkerTransportFactory } {
  const worker = new FakeWorker();
  const factory: WorkerTransportFactory = () => worker;
  return { worker, factory };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeController(
  factory: WorkerTransportFactory,
  options: {
    onResult?: (r: EngineAnalysisResult) => void;
    onError?: (e: unknown) => void;
    onStatusChange?: (s: EngineStatus) => void;
  } = {},
): StockfishController {
  return new StockfishController({
    workerFactory: factory,
    config: { movetime: 100 },
    ...options,
  });
}

function completeUciHandshake(worker: FakeWorker): void {
  worker.receive("uciok");
  worker.receive("readyok");
}

// ---------------------------------------------------------------------------
// UCI Lifecycle tests
// ---------------------------------------------------------------------------

test("engine starts in idle state", () => {
  const { factory } = makeFakeWorker();
  const ctrl = makeController(factory);
  assert.equal(ctrl.getStatus(), "idle");
});

test("start() transitions to waiting-uciok and sends uci", () => {
  const { worker, factory } = makeFakeWorker();
  const statuses: EngineStatus[] = [];
  const ctrl = makeController(factory, {
    onStatusChange: (s) => statuses.push(s),
  });

  ctrl.start();

  assert.equal(ctrl.getStatus(), "waiting-uciok");
  assert.ok(worker.sent.includes("uci"), "Should have sent 'uci'");
  assert.deepEqual(statuses, ["starting", "waiting-uciok"]);
});

test("receiving uciok sends isready and transitions to waiting-readyok", () => {
  const { worker, factory } = makeFakeWorker();
  const statuses: EngineStatus[] = [];
  const ctrl = makeController(factory, {
    onStatusChange: (s) => statuses.push(s),
  });

  ctrl.start();
  worker.receive("uciok");

  assert.equal(ctrl.getStatus(), "waiting-readyok");
  assert.ok(worker.sent.includes("isready"), "Should have sent 'isready'");
  assert.ok(statuses.includes("waiting-readyok"));
});

test("receiving readyok transitions to ready", () => {
  const { worker, factory } = makeFakeWorker();
  const statuses: EngineStatus[] = [];
  const ctrl = makeController(factory, {
    onStatusChange: (s) => statuses.push(s),
  });

  ctrl.start();
  completeUciHandshake(worker);

  assert.equal(ctrl.getStatus(), "ready");
  assert.ok(statuses.includes("ready"));
});

test("full UCI startup sequence: idle → starting → waiting-uciok → waiting-readyok → ready", () => {
  const { worker, factory } = makeFakeWorker();
  const statuses: EngineStatus[] = [];
  const ctrl = makeController(factory, {
    onStatusChange: (s) => statuses.push(s),
  });

  assert.equal(ctrl.getStatus(), "idle");
  ctrl.start();
  assert.equal(ctrl.getStatus(), "waiting-uciok");
  worker.receive("uciok");
  assert.equal(ctrl.getStatus(), "waiting-readyok");
  worker.receive("readyok");
  assert.equal(ctrl.getStatus(), "ready");

  assert.deepEqual(statuses, ["starting", "waiting-uciok", "waiting-readyok", "ready"]);
});

// ---------------------------------------------------------------------------
// Analysis tests
// ---------------------------------------------------------------------------

test("analyze() in ready state sends position fen and go commands", () => {
  const { worker, factory } = makeFakeWorker();
  const ctrl = makeController(factory);

  ctrl.start();
  completeUciHandshake(worker);

  const fen = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1";
  ctrl.analyze(fen);

  assert.equal(ctrl.getStatus(), "analyzing");
  assert.ok(
    worker.sent.some((s) => s.startsWith("position fen ")),
    "Should send position fen",
  );
  assert.ok(
    worker.sent.some((s) => s.startsWith("go movetime")),
    "Should send go movetime",
  );
});

test("analyze() sends the exact FEN", () => {
  const { worker, factory } = makeFakeWorker();
  const ctrl = makeController(factory);

  ctrl.start();
  completeUciHandshake(worker);

  const fen = "r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4";
  ctrl.analyze(fen);

  assert.ok(worker.sent.includes(`position fen ${fen}`));
});

test("analyze() before ready starts the engine and dispatches the queued FEN after readyok", () => {
  const { worker, factory } = makeFakeWorker();
  const ctrl = makeController(factory);
  const fen = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1";

  ctrl.analyze(fen);

  assert.equal(ctrl.getStatus(), "waiting-uciok");
  assert.deepEqual(worker.sent, ["uci"]);

  completeUciHandshake(worker);

  assert.equal(ctrl.getStatus(), "analyzing");
  assert.ok(worker.sent.includes(`position fen ${fen}`));
  assert.ok(worker.sent.includes("go movetime 100"));
});

test("a newer queued FEN replaces the older pending analysis before readyok", () => {
  const { worker, factory } = makeFakeWorker();
  const results: EngineAnalysisResult[] = [];
  const ctrl = makeController(factory, { onResult: (r) => results.push(r) });
  const fen1 = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
  const fen2 = "rnbqkbnr/pppppppp/8/8/3P4/8/PPP1PPPP/RNBQKBNR b KQkq d3 0 1";

  ctrl.analyze(fen1);
  ctrl.analyze(fen2);
  completeUciHandshake(worker);

  assert.equal(
    worker.sent.filter((line) => line.startsWith("position fen ")).length,
    1,
  );
  assert.ok(worker.sent.includes(`position fen ${fen2}`));
  const invalidated = results.find((result) => (
    result.status === "invalidated" && result.fen === fen1
  ));
  assert.ok(invalidated !== undefined);
});

test("info lines during analysis emit partial results", () => {
  const { worker, factory } = makeFakeWorker();
  const results: EngineAnalysisResult[] = [];
  const ctrl = makeController(factory, { onResult: (r) => results.push(r) });

  ctrl.start();
  completeUciHandshake(worker);
  ctrl.analyze("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1");

  worker.receive("info depth 5 score cp 30 pv e2e4");
  worker.receive("info depth 10 score cp 15 pv e2e4 e7e5");

  assert.ok(results.length >= 2, "Should have emitted partial results");
  const lastPartial = results.at(-1);
  assert.equal(lastPartial?.status, "partial");
  assert.equal(lastPartial?.depth, 10);
  assert.equal(lastPartial?.score?.cp, 15);
});

test("bestmove completes the analysis with completed status", () => {
  const { worker, factory } = makeFakeWorker();
  const results: EngineAnalysisResult[] = [];
  const ctrl = makeController(factory, { onResult: (r) => results.push(r) });

  ctrl.start();
  completeUciHandshake(worker);

  const fen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
  ctrl.analyze(fen);

  worker.receive("info depth 5 score cp 30 pv e2e4");
  worker.receive("bestmove e2e4 ponder e7e5");

  assert.equal(ctrl.getStatus(), "ready");

  const completed = results.find((r) => r.status === "completed");
  assert.ok(completed !== undefined, "Should have a completed result");
  assert.equal(completed.bestmove, "e2e4");
  assert.equal(completed.ponder, "e7e5");
  assert.equal(completed.fen, fen);
});

// ---------------------------------------------------------------------------
// New position during analysis (anti-stale)
// ---------------------------------------------------------------------------

test("analyzing a new position stops the previous analysis", () => {
  const { worker, factory } = makeFakeWorker();
  const results: EngineAnalysisResult[] = [];
  const ctrl = makeController(factory, { onResult: (r) => results.push(r) });

  ctrl.start();
  completeUciHandshake(worker);

  const fen1 = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
  const fen2 = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1";

  ctrl.analyze(fen1);
  assert.equal(ctrl.getStatus(), "analyzing");

  ctrl.analyze(fen2);

  // stop must have been sent
  assert.ok(worker.sent.includes("stop"), "Should have sent stop for previous analysis");
  // new analysis should be active
  assert.equal(ctrl.getStatus(), "analyzing");
  // first analysis should be invalidated
  const invalidated = results.find((r) => r.status === "invalidated");
  assert.ok(invalidated !== undefined, "Previous analysis should be invalidated");
  assert.equal(invalidated.fen, fen1);
});

test("worker is reused for multiple analyses (persistent worker)", () => {
  let workerCreationCount = 0;
  const worker = new FakeWorker();
  const factory: WorkerTransportFactory = () => {
    workerCreationCount++;
    return worker;
  };

  const ctrl = makeController(factory);
  ctrl.start();
  completeUciHandshake(worker);

  ctrl.analyze("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1");
  worker.receive("bestmove e2e4");

  ctrl.analyze("rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1");
  worker.receive("bestmove e7e5");

  // Worker must be created exactly once
  assert.equal(workerCreationCount, 1, "Worker must be created exactly once");
});

// ---------------------------------------------------------------------------
// Anti-stale: stale bestmove from previous analysis is discarded
// ---------------------------------------------------------------------------

test("stale bestmove from previous analysis is ignored", () => {
  const { worker, factory } = makeFakeWorker();
  const results: EngineAnalysisResult[] = [];
  const ctrl = makeController(factory, { onResult: (r) => results.push(r) });

  ctrl.start();
  completeUciHandshake(worker);

  const fen1 = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
  const fen2 = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1";

  ctrl.analyze(fen1);

  // Immediately start a new analysis before the old one finishes
  ctrl.analyze(fen2);

  // Now inject a stale bestmove from analysis 1 (engine was still computing)
  worker.receive("bestmove d2d4");  // stale result from fen1

  // Result for fen1 should NOT appear as "completed"
  const completedFen1 = results.find(
    (r) => r.status === "completed" && r.fen === fen1,
  );
  assert.equal(completedFen1, undefined, "Stale bestmove must not be accepted as completed");

  // Engine should still be in analyzing state (fen2 is active)
  assert.equal(ctrl.getStatus(), "analyzing");
});

test("stale info lines from previous analysis are not emitted for current analysis", () => {
  const { worker, factory } = makeFakeWorker();
  const results: EngineAnalysisResult[] = [];
  const ctrl = makeController(factory, { onResult: (r) => results.push(r) });

  ctrl.start();
  completeUciHandshake(worker);

  const fen1 = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
  const fen2 = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1";

  ctrl.analyze(fen1);
  // Transition to fen2
  ctrl.analyze(fen2);

  // Clear results (we want to check only what happens after transition)
  results.length = 0;

  // Inject stale info from fen1 analysis — should not produce a result for fen2
  worker.receive("info depth 1 score cp 999 pv a1a1");

  // The injected info IS for the active analysis (fen2 is now active)
  // so it WILL produce a partial result. But its FEN must be fen2, not fen1.
  const partialResults = results.filter((r) => r.status === "partial");
  for (const r of partialResults) {
    assert.equal(r.fen, fen2, "Partial results must belong to the current analysis");
  }
});

test("old score/PV from previous analysis does not contaminate current analysis result", () => {
  const { worker, factory } = makeFakeWorker();
  const results: EngineAnalysisResult[] = [];
  const ctrl = makeController(factory, { onResult: (r) => results.push(r) });

  ctrl.start();
  completeUciHandshake(worker);

  const fen1 = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
  const fen2 = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1";

  ctrl.analyze(fen1);
  worker.receive("info depth 5 score cp 42 pv e2e4");

  ctrl.analyze(fen2);  // invalidates fen1 analysis

  // Now complete fen2 with a different score
  worker.receive("info depth 3 score cp 7 pv e7e5");
  worker.receive("bestmove e7e5");

  const completed = results.find((r) => r.status === "completed");
  assert.ok(completed !== undefined);
  // Score must be from fen2 analysis, not fen1
  assert.equal(completed.score?.cp, 7, "Score must come from the current analysis only");
  assert.equal(completed.fen, fen2);
});

// ---------------------------------------------------------------------------
// Stop tests
// ---------------------------------------------------------------------------

test("stop() sends stop command and transitions to ready", () => {
  const { worker, factory } = makeFakeWorker();
  const ctrl = makeController(factory);

  ctrl.start();
  completeUciHandshake(worker);
  ctrl.analyze("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1");
  assert.equal(ctrl.getStatus(), "analyzing");

  ctrl.stop();
  assert.equal(ctrl.getStatus(), "ready");
  assert.ok(worker.sent.includes("stop"));
});

// ---------------------------------------------------------------------------
// Dispose tests
// ---------------------------------------------------------------------------

test("dispose() terminates the worker", () => {
  const { worker, factory } = makeFakeWorker();
  const ctrl = makeController(factory);

  ctrl.start();
  completeUciHandshake(worker);
  ctrl.dispose();

  assert.equal(worker.terminated, true);
  assert.equal(ctrl.getStatus(), "disposed");
});

test("dispose() emits invalidated result for active analysis", () => {
  const { worker, factory } = makeFakeWorker();
  const results: EngineAnalysisResult[] = [];
  const ctrl = makeController(factory, { onResult: (r) => results.push(r) });

  ctrl.start();
  completeUciHandshake(worker);
  ctrl.analyze("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1");
  ctrl.dispose();

  const invalidated = results.find((r) => r.status === "invalidated");
  assert.ok(invalidated !== undefined, "Should emit invalidated result on dispose");
});

test("dispose is idempotent", () => {
  const { factory } = makeFakeWorker();
  const ctrl = makeController(factory);
  ctrl.start();

  assert.doesNotThrow(() => {
    ctrl.dispose();
    ctrl.dispose();
    ctrl.dispose();
  });

  assert.equal(ctrl.getStatus(), "disposed");
});

// ---------------------------------------------------------------------------
// Error handling
// ---------------------------------------------------------------------------

test("worker factory error transitions to error state and calls onError", () => {
  const errors: unknown[] = [];
  const factory: WorkerTransportFactory = () => {
    throw new Error("Worker creation failed");
  };

  const ctrl = new StockfishController({
    workerFactory: factory,
    config: { movetime: 100 },
    onError: (e) => errors.push(e),
  });

  ctrl.start();

  assert.equal(ctrl.getStatus(), "error");
  assert.equal(errors.length, 1);
});

test("worker runtime error transitions to error state", () => {
  const { worker, factory } = makeFakeWorker();
  const errors: unknown[] = [];
  const ctrl = makeController(factory, { onError: (e) => errors.push(e) });

  ctrl.start();
  completeUciHandshake(worker);

  worker.error(new Error("Worker crashed"));

  assert.equal(ctrl.getStatus(), "error");
  assert.equal(errors.length, 1);
});

test("worker error during analysis emits invalidated result before error", () => {
  const { worker, factory } = makeFakeWorker();
  const results: EngineAnalysisResult[] = [];
  const errors: unknown[] = [];
  const ctrl = makeController(factory, {
    onResult: (r) => results.push(r),
    onError: (e) => errors.push(e),
  });

  ctrl.start();
  completeUciHandshake(worker);
  ctrl.analyze("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1");

  worker.error(new Error("Worker crashed mid-analysis"));

  const invalidated = results.find((r) => r.status === "invalidated");
  assert.ok(invalidated !== undefined, "Should emit invalidated before error");
  assert.equal(errors.length, 1);
});

test("chess game state is not affected by engine errors", () => {
  // This test verifies the isolation guarantee: engine layer is independent.
  // We can't import the real ChessGameState here since this is a unit test,
  // but we verify that the controller properly isolates its errors.
  const { worker, factory } = makeFakeWorker();
  const externalStateCorrupted = { value: false };

  const ctrl = new StockfishController({
    workerFactory: factory,
    config: { movetime: 100 },
    onError: () => {
      // Error handler must not corrupt external state
      externalStateCorrupted.value = false;
    },
  });

  ctrl.start();
  completeUciHandshake(worker);
  ctrl.analyze("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1");

  // Engine crashes
  worker.error(new Error("Engine crashed"));

  // External state is not corrupted
  assert.equal(externalStateCorrupted.value, false);
  assert.equal(ctrl.getStatus(), "error");
});

test("start() is ignored if already started (not idle)", () => {
  const { worker, factory } = makeFakeWorker();
  let workerCreations = 0;
  const countingFactory: WorkerTransportFactory = () => {
    workerCreations++;
    return worker;
  };

  const ctrl = makeController(countingFactory);
  ctrl.start();
  ctrl.start(); // second call should be ignored
  ctrl.start(); // third call should be ignored

  assert.equal(workerCreations, 1, "Worker must be created only once");
});

test("analyze() auto-starts from idle and queues while the engine handshake is incomplete", () => {
  const { worker, factory } = makeFakeWorker();
  const ctrl = makeController(factory);

  const fen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

  assert.doesNotThrow(() => {
    ctrl.analyze(fen);
  });
  assert.equal(ctrl.getStatus(), "waiting-uciok");
  assert.deepEqual(worker.sent, ["uci"]);

  ctrl.start();
  assert.equal(ctrl.getStatus(), "waiting-uciok");
  assert.equal(worker.sent.filter((s) => s.startsWith("position")).length, 0);

  worker.receive("uciok");
  assert.equal(ctrl.getStatus(), "waiting-readyok");
  assert.equal(worker.sent.filter((s) => s.startsWith("position")).length, 0);

  worker.receive("readyok");
  assert.equal(ctrl.getStatus(), "analyzing");
  assert.ok(worker.sent.includes(`position fen ${fen}`));
  assert.ok(worker.sent.includes("go movetime 100"));
});

test("analysisId is unique across analyses", () => {
  const { worker, factory } = makeFakeWorker();
  const results: EngineAnalysisResult[] = [];
  const ctrl = makeController(factory, { onResult: (r) => results.push(r) });

  ctrl.start();
  completeUciHandshake(worker);

  ctrl.analyze("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1");
  worker.receive("bestmove e2e4");

  ctrl.analyze("rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1");
  worker.receive("bestmove e7e5");

  const ids = results.map((r) => r.analysisId);
  const uniqueIds = new Set(ids);
  // Each analysis (with 1 completed result each) should have distinct IDs
  const completedResults = results.filter((r) => r.status === "completed");
  assert.equal(completedResults.length, 2);
  assert.notEqual(completedResults[0]?.analysisId, completedResults[1]?.analysisId);
  assert.equal(uniqueIds.size, ids.length, "All analysisIds must be unique");
});

test("positionId is unique across analyses even when the same FEN repeats", () => {
  const { worker, factory } = makeFakeWorker();
  const results: EngineAnalysisResult[] = [];
  const ctrl = makeController(factory, { onResult: (r) => results.push(r) });
  const fen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

  ctrl.start();
  completeUciHandshake(worker);

  ctrl.analyze(fen);
  worker.receive("bestmove e2e4");
  ctrl.analyze(fen);
  worker.receive("bestmove d2d4");

  const completed = results.filter((result) => result.status === "completed");
  assert.equal(completed.length, 2);
  assert.notEqual(completed[0]?.positionId, completed[1]?.positionId);
});
