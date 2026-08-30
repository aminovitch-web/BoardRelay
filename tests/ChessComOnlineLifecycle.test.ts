import assert from "node:assert/strict";
import test from "node:test";

import {
  ChessComOnlineAdapter,
  type AdapterEventHandlers,
  type ChessComOnlineState,
} from "../src/chesscom/ChessComOnlineAdapter.js";
/*
 * Keep lifecycle tests at the public adapter boundary except for the rollback
 * integration case below, which guards against two live DOM observers.
 */
import type {
  MoveObserverRuntime,
} from "../src/chesscom/moveObserver.js";
import {
  ChessComOnlineLifecycle,
  DEFAULT_LIFECYCLE_RECONCILE_MS,
  type ChessGameStatePort,
  type LifecycleRuntime,
  type OnlineAdapterFactory,
  type OnlineAdapterPort,
} from "../src/extension/ChessComOnlineLifecycle.js";
import type { MoveHistoryObserverSnapshot } from "../src/chesscom/moveHistoryReader.js";
import type { Logger } from "../src/diagnostics/logger.js";
import { createBoardSnapshot } from "../src/game/boardSnapshot.js";
import type { BoardSnapshot, PieceState } from "../src/game/types.js";
import type {
  MutationObserverFactory,
  MutationObserverPort,
} from "../src/chesscom/moveObserver.js";
import type { CapturedPiecesSnapshot } from "../src/chesscom/capturedPiecesReader.js";
import { SELECTORS } from "../src/chesscom/selectors.js";
import { Chess } from "../src/chess/chessJs.js";
import { projectChessBoard } from "../src/chess/chessBoardProjection.js";
import type { ChessReconstructionCandidate } from "../src/chess/ChessHistoryReconstructor.js";
import {
  ChessGameState,
  type ChessReconstructionAdoptionResult,
  type ChessObservationContext,
  type ChessObservationResult,
  type ChessState,
} from "../src/chess/ChessGameState.js";
import type {
  AppMode,
  EngineAnalysisResult,
  EngineLifecycleCallbacks,
} from "../src/engine/engineTypes.js";
import { BOARDRELAY_MODE_ATTRIBUTE } from "../src/engine/modeGuard.js";
import type {
  BoardRelayOverlayControllerFactory,
  BoardRelayOverlayControllerOptions,
  BoardRelayOverlayViewModel,
} from "../src/overlay/overlayTypes.js";
import { REAL_MOVE_HISTORY_SAN, realMoveHistoryRoot } from "./moveHistoryFixture.js";

const wp = (square: PieceState["square"]): PieceState => ({
  color: "white",
  type: "pawn",
  square,
});

class LifecycleLogger implements Logger {
  readonly debugMessages: string[] = [];
  readonly infoMessages: string[] = [];
  readonly warnMessages: string[] = [];
  readonly errorMessages: string[] = [];

  debug(message: string): void { this.debugMessages.push(message); }
  info(message: string): void { this.infoMessages.push(message); }
  warn(message: string): void { this.warnMessages.push(message); }
  error(message: string): void { this.errorMessages.push(message); }
}

class LifecycleManualRuntime implements LifecycleRuntime {
  readonly scheduledDelays: number[] = [];
  cancelled = 0;
  cancelError: Error | undefined;
  private nextHandle = 1;
  private readonly jobs = new Map<number, () => void>();

  schedule(callback: () => void, delayMs: number): unknown {
    const handle = this.nextHandle++;
    this.jobs.set(handle, callback);
    this.scheduledDelays.push(delayMs);
    return handle;
  }

  cancel(handle: unknown): void {
    if (typeof handle === "number" && this.jobs.delete(handle)) this.cancelled++;
    if (this.cancelError !== undefined) throw this.cancelError;
  }

  get pendingCount(): number { return this.jobs.size; }

  flush(): void {
    const callbacks = [...this.jobs.values()];
    this.jobs.clear();
    for (const callback of callbacks) callback();
  }
}

class BoardManualRuntime implements MoveObserverRuntime {
  private nextHandle = 1;
  private nowMs = 1;
  private readonly jobs = new Map<number, () => void>();

  now(): number { return this.nowMs++; }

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
}

class SpyChessGameState implements ChessGameStatePort {
  readonly observeCalls: Array<{
    readonly snapshot: BoardSnapshot;
    readonly context: ChessObservationContext;
  }> = [];
  readonly operations: string[] = [];
  resetCalls = 0;
  throwOnObserveCall: number | null = null;
  private readonly inner = new ChessGameState();

  observe(
    snapshot: BoardSnapshot,
    context: ChessObservationContext = {},
  ): ChessObservationResult {
    this.operations.push("observe");
    this.observeCalls.push({ snapshot, context });
    if (this.observeCalls.length === this.throwOnObserveCall) {
      throw new Error("chess observe boom");
    }
    return this.inner.observe(snapshot, context);
  }

  getState(): ChessState {
    return this.inner.getState();
  }

  reset(): void {
    this.operations.push("reset");
    this.resetCalls++;
    this.inner.reset();
  }

  adoptReconstruction(
    candidate: ChessReconstructionCandidate,
    observedBoard: BoardSnapshot,
  ): ChessReconstructionAdoptionResult {
    this.operations.push("adoptReconstruction");
    return this.inner.adoptReconstruction(candidate, observedBoard);
  }
}

class FakeEngineController {
  readonly analyzeCalls: string[] = [];
  readonly statusChanges: string[] = [];
  startCalls = 0;
  stopCalls = 0;
  disposeCalls = 0;
  status = "idle";
  callbacks: EngineLifecycleCallbacks | null = null;

  start(): void {
    this.startCalls++;
    this.status = "ready";
    this.statusChanges.push("ready");
  }

  analyze(fen: string): void {
    this.analyzeCalls.push(fen);
    this.status = "analyzing";
    this.statusChanges.push("analyzing");
  }

  stop(): void {
    this.stopCalls++;
    this.status = "ready";
    this.statusChanges.push("ready");
  }

  dispose(): void {
    this.disposeCalls++;
    this.status = "disposed";
    this.statusChanges.push("disposed");
  }

  getStatus(): "idle" | "ready" | "analyzing" | "disposed" {
    return this.status as "idle" | "ready" | "analyzing" | "disposed";
  }
}

class FakeOverlayController {
  readonly updates: BoardRelayOverlayViewModel[] = [];
  disposeCalls = 0;
  throwOnUpdateCall: number | null = null;
  onModeChange: ((mode: AppMode) => AppMode | null | void) | null = null;

  update(viewModel: BoardRelayOverlayViewModel): void {
    this.updates.push(structuredClone(viewModel));
    if (this.updates.length === this.throwOnUpdateCall) {
      throw new Error("overlay update boom");
    }
  }

  dispose(): void {
    this.disposeCalls++;
  }

  requestMode(mode: AppMode): AppMode | null | void {
    return this.onModeChange?.(mode);
  }
}

interface RootObserverHarness {
  readonly factory: MutationObserverFactory;
  dirty(): void;
  readonly target: Node | null;
  readonly options: MutationObserverInit | null;
  readonly disconnected: boolean;
}

function rootObserverHarness(): RootObserverHarness {
  let onDirty: (() => void) | null = null;
  let target: Node | null = null;
  let options: MutationObserverInit | null = null;
  let disconnected = false;
  const observer: MutationObserverPort = {
    observe(receivedTarget, receivedOptions): void {
      target = receivedTarget;
      options = receivedOptions;
    },
    disconnect(): void { disconnected = true; },
  };

  return {
    factory(callback): MutationObserverPort {
      onDirty = callback;
      return observer;
    },
    dirty(): void {
      if (onDirty === null) throw new Error("root observer not started");
      onDirty();
    },
    get target(): Node | null { return target; },
    get options(): MutationObserverInit | null { return options; },
    get disconnected(): boolean { return disconnected; },
  };
}

interface MutableLifecycleRoot extends ParentNode, Node {
  board: Element | null;
  documentElement: {
    getAttribute(name: string): string | null;
    setAttribute(name: string, value: string): void;
  };
}

function mutableRoot(board: Element | null): MutableLifecycleRoot {
  const attributes = new Map<string, string>();
  const documentElement = {
    getAttribute(name: string): string | null {
      return attributes.get(name) ?? null;
    },
    setAttribute(name: string, value: string): void {
      attributes.set(name, value);
    },
  };
  const root = {
    board,
    documentElement,
    querySelector(selector: string): Element | null {
      assert.equal(selector, SELECTORS.BOARD);
      return this.board;
    },
  };
  return root as unknown as MutableLifecycleRoot;
}

function boardNode(): Element {
  return {} as Element;
}

function chessComPieceClasses(piece: PieceState): readonly string[] {
  const pieceCode = piece.type === "knight" ? "n" : piece.type[0];
  const file = piece.square.charCodeAt(0) - "a".charCodeAt(0) + 1;
  return [
    "piece",
    `${piece.color === "white" ? "w" : "b"}${pieceCode}`,
    `square-${file}${piece.square[1]}`,
  ];
}

function mutableChessBoard(initial: BoardSnapshot): {
  readonly element: Element;
  setSnapshot(snapshot: BoardSnapshot): void;
} {
  let pieces = initial.pieces.map((piece) => ({
    classList: chessComPieceClasses(piece),
  } as unknown as Element));
  return {
    element: {
      querySelectorAll(selector: string): NodeListOf<Element> {
        assert.equal(selector, SELECTORS.PIECE);
        return pieces as unknown as NodeListOf<Element>;
      },
    } as unknown as Element,
    setSnapshot(snapshot): void {
      pieces = snapshot.pieces.map((piece) => ({
        classList: chessComPieceClasses(piece),
      } as unknown as Element));
    },
  };
}

function onlineRootForRealAdapter(board: Element): ParentNode & Node {
  const historyRoot = realMoveHistoryRoot();
  return {
    querySelector(selector: string): Element | null {
      if (selector === SELECTORS.BOARD) return board;
       if (selector === SELECTORS.MOVE_HISTORY_WRAPPER) {
        return historyRoot.querySelector(SELECTORS.MOVE_HISTORY_WRAPPER);
      }
      return null;
    },
    querySelectorAll(): NodeListOf<Element> {
      return [] as unknown as NodeListOf<Element>;
    },
  } as unknown as ParentNode & Node;
}

function chessSnapshot(
  moves: readonly string[] = [],
  timestamp = moves.length,
): BoardSnapshot {
  const chess = new Chess();
  for (const move of moves) chess.move(move);
  return projectChessBoard(chess, timestamp);
}

function onlineState(snapshot: BoardSnapshot): ChessComOnlineState {
  return {
    board: { kind: "success", snapshot },
    clocks: {
      white: "04:58",
      black: "05:00",
      activeColor: "white",
      timestamp: snapshot.timestamp,
    },
    capturedPieces: { groups: [], timestamp: snapshot.timestamp },
    players: {
      authenticated: {
        kind: "unavailable",
        reason: "authenticated-member-link-not-found",
      },
      local: { username: null, position: null, color: null, rating: null },
      opponent: { username: null, position: null, color: null, rating: null },
      unavailableReason: "authenticated-member-link-not-found",
      mismatches: [],
      timestamp: snapshot.timestamp,
    },
  };
}

function availablePlayers(
  localColor: "white" | "black",
  localPosition: "top" | "bottom",
  timestamp: number,
): ChessComOnlineState["players"] {
  const opponentColor = localColor === "white" ? "black" : "white";
  const opponentPosition = localPosition === "top" ? "bottom" : "top";
  return {
    authenticated: {
      kind: "available",
      username: "Dalkoniow",
      source: "sidebar-member-link",
    },
    local: {
      username: "Dalkoniow",
      position: localPosition,
      color: localColor,
      rating: null,
    },
    opponent: {
      username: "varaa2",
      position: opponentPosition,
      color: opponentColor,
      rating: null,
    },
    unavailableReason: null,
    mismatches: [],
    timestamp,
  };
}

function engineResult(
  overrides: Partial<EngineAnalysisResult> & Pick<EngineAnalysisResult, "analysisId" | "positionId" | "fen" | "status">,
): EngineAnalysisResult {
  return {
    analysisId: overrides.analysisId,
    positionId: overrides.positionId,
    fen: overrides.fen,
    status: overrides.status,
    depth: overrides.depth ?? 0,
    score: overrides.score ?? null,
    pv: overrides.pv ?? [],
    bestmove: overrides.bestmove ?? null,
    ponder: overrides.ponder ?? null,
  };
}

interface FakeAdapterOptions {
  readonly name: string;
  readonly order: string[];
  readonly snapshot?: BoardSnapshot;
  readonly connectError?: Error;
  readonly disconnectError?: Error;
  readonly readError?: Error;
  readonly connectResult?: boolean;
  readonly capturedPieces?: CapturedPiecesSnapshot;
  readonly stateProvider?: (timestamp: number | undefined) => ChessComOnlineState;
  readonly historyProvider?: (timestamp: number | undefined) => MoveHistoryObserverSnapshot;
}

class FakeAdapter implements OnlineAdapterPort {
  readonly name: string;
  connectCalls = 0;
  disconnectCalls = 0;
  readonly readStateCalls: Array<number | undefined> = [];
  readonly refreshMoveHistoryCalls: Array<number | undefined> = [];
  handlers: AdapterEventHandlers | null = null;
  private readonly options: FakeAdapterOptions;
  private readonly snapshot: BoardSnapshot;

  constructor(options: FakeAdapterOptions) {
    this.options = options;
    this.name = options.name;
    this.snapshot = options.snapshot ?? createBoardSnapshot([wp("d2")], 10);
  }

  connect(handlers: AdapterEventHandlers): boolean {
    this.connectCalls++;
    this.options.order.push(`connect:${this.name}`);
    if (this.options.connectError !== undefined) throw this.options.connectError;
    this.handlers = handlers;
    const connected = this.options.connectResult ?? true;
    if (connected) {
      handlers.onMoveHistory?.(
        this.options.historyProvider?.(this.snapshot.timestamp)
        ?? {
          status: "history-hydrating",
          completeFromStart: false,
          reason: "history-hydrating",
          source: "chesscom-dom-move-list",
          timestamp: this.snapshot.timestamp,
          plies: [],
        },
      );
      handlers.onSnapshot?.(this.snapshot);
    }
    return connected;
  }

  disconnect(): void {
    this.disconnectCalls++;
    this.options.order.push(`disconnect:${this.name}`);
    if (this.options.disconnectError !== undefined) throw this.options.disconnectError;
  }

  readState(timestamp?: number): ChessComOnlineState {
    this.readStateCalls.push(timestamp);
    if (this.options.readError !== undefined) throw this.options.readError;
    if (this.options.stateProvider !== undefined) {
      return this.options.stateProvider(timestamp);
    }
    const state = onlineState(this.snapshot);
    return this.options.capturedPieces === undefined
      ? state
      : { ...state, capturedPieces: this.options.capturedPieces };
  }

  refreshMoveHistory(): void {
    const timestamp = this.readStateCalls.at(-1);
    this.refreshMoveHistoryCalls.push(timestamp);
    this.handlers?.onMoveHistory?.(
      this.options.historyProvider?.(timestamp)
      ?? {
        status: "history-hydrating",
        completeFromStart: false,
        reason: "history-hydrating",
        source: "chesscom-dom-move-list",
        timestamp: timestamp ?? -1,
        plies: [],
      },
    );
  }
}

function adapterQueue(adapters: readonly FakeAdapter[]): OnlineAdapterFactory {
  let index = 0;
  return () => {
    const adapter = adapters[index++];
    if (adapter === undefined) throw new Error("unexpected adapter construction");
    return adapter;
  };
}

function lifecycleHarness(
  root: MutableLifecycleRoot,
  adapters: readonly FakeAdapter[],
  context: {
    readonly chessGameStateFactory?: () => ChessGameStatePort;
    readonly now?: () => number;
    readonly urlProvider?: () => string;
    readonly modeProvider?: () => AppMode;
    readonly engineControllerFactory?: () => FakeEngineController;
    readonly overlayControllerFactory?: BoardRelayOverlayControllerFactory;
  } = {},
): {
  readonly lifecycle: ChessComOnlineLifecycle;
  readonly runtime: LifecycleManualRuntime;
  readonly observer: RootObserverHarness;
  readonly logger: LifecycleLogger;
} {
  const runtime = new LifecycleManualRuntime();
  const observer = rootObserverHarness();
  const logger = new LifecycleLogger();
  const engineControllerFactory = context.engineControllerFactory;
  const overlayControllerFactory = context.overlayControllerFactory;
  return {
    lifecycle: new ChessComOnlineLifecycle({
      root,
      adapterFactory: adapterQueue(adapters),
      observerFactory: observer.factory,
      runtime,
      logger,
      ...(context.chessGameStateFactory === undefined
        ? {}
        : { chessGameStateFactory: context.chessGameStateFactory }),
      ...(context.now === undefined ? {} : { now: context.now }),
      ...(context.urlProvider === undefined ? {} : { urlProvider: context.urlProvider }),
      ...(context.modeProvider === undefined ? {} : { modeProvider: context.modeProvider }),
      ...(engineControllerFactory === undefined
        ? {}
        : {
            engineControllerFactory: (callbacks: EngineLifecycleCallbacks) => {
              const engine = engineControllerFactory();
              engine.callbacks = callbacks;
              return engine;
            },
          }),
      ...(overlayControllerFactory === undefined
        ? {}
        : { overlayControllerFactory }),
    }),
    runtime,
    observer,
    logger,
  };
}

test("correlates snapshots with game id, stable board identity, and observer age", () => {
  const boardA = boardNode();
  const root = mutableRoot(boardA);
  const order: string[] = [];
  const adapterA = new FakeAdapter({ name: "A", order });
  const adapterB = new FakeAdapter({ name: "B", order });
  let nowMs = 100;
  let url = "https://www.chess.com/game/live/111";
  const harness = lifecycleHarness(root, [adapterA, adapterB], {
    now: () => nowMs,
    urlProvider: () => url,
  });

  harness.lifecycle.start();
  nowMs = 350;
  adapterA.handlers?.onSnapshot?.(createBoardSnapshot([wp("d4")], 20));
  url = "https://www.chess.com/game/live/222";
  nowMs = 500;
  adapterA.handlers?.onSnapshot?.(createBoardSnapshot([wp("e4")], 30));

  root.board = boardNode();
  nowMs = 800;
  harness.observer.dirty();
  harness.runtime.flush();

  assert.deepEqual(harness.logger.debugMessages.filter((message) => (
    message.startsWith("Game context")
  )), [
    [
      "Game context",
      "url: /game/live/111",
      "gameId: 111",
      "boardInstance: 1",
      "observerInstance: 1",
      "observerAgeMs: 0",
    ].join("\n"),
    [
      "Game context",
      "url: /game/live/111",
      "gameId: 111",
      "boardInstance: 1",
      "observerInstance: 1",
      "observerAgeMs: 250",
    ].join("\n"),
    [
      "Game context",
      "url: /game/live/222",
      "gameId: 222",
      "boardInstance: 1",
      "observerInstance: 1",
      "observerAgeMs: 400",
    ].join("\n"),
    [
      "Game context",
      "url: /game/live/222",
      "gameId: 222",
      "boardInstance: 2",
      "observerInstance: 2",
      "observerAgeMs: 0",
    ].join("\n"),
  ]);
  assert.equal(adapterA.connectCalls, 1);
  assert.equal(adapterA.disconnectCalls, 1);
  assert.equal(adapterB.connectCalls, 1);
});

test("starts once, observes before detection, and reports a present board snapshot", () => {
  const board = boardNode();
  const root = mutableRoot(board);
  const order: string[] = [];
  const adapter = new FakeAdapter({ name: "A", order });
  const harness = lifecycleHarness(root, [adapter]);

  assert.equal(harness.lifecycle.start(), true);
  assert.equal(harness.lifecycle.start(), false);

  assert.equal(harness.observer.target, root);
  assert.deepEqual(harness.observer.options, {
    attributes: true,
    attributeFilter: ["id"],
    childList: true,
    subtree: true,
  });
  assert.equal(adapter.connectCalls, 1);
  assert.deepEqual(harness.logger.infoMessages.filter((message) => (
    !message.startsWith("Chess observe ")
    && !message.startsWith("Move history snapshot")
    && !message.startsWith("Chess reconstruction ")
  )).slice(0, 6), [
    "Adapter started",
    "Board detected",
    [
      "Snapshot synchronized",
      "total: 1",
      "white: 1",
      "black: 0",
      "white pieces:",
      "K: -",
      "Q: -",
      "R: -",
      "B: -",
      "N: -",
      "P: d2",
      "black pieces:",
      "K: -",
      "Q: -",
      "R: -",
      "B: -",
      "N: -",
      "P: -",
    ].join("\n"),
    "Turn: white",
    "Clock white: 04:58",
    "Clock black: 05:00",
  ]);
});

test("reports authenticated player, clock, and game summary from one fresh state read", () => {
  const root = mutableRoot(boardNode());
  const order: string[] = [];
  const callbackSnapshot = createBoardSnapshot([wp("d2")], 10);
  const deliberatelyDifferentStateBoard = createBoardSnapshot([
    { color: "black", type: "king", square: "e8" },
  ], 10);
  const adapter = new FakeAdapter({
    name: "A",
    order,
    snapshot: callbackSnapshot,
    stateProvider: (timestamp) => ({
      ...onlineState(deliberatelyDifferentStateBoard),
      players: availablePlayers("white", "bottom", timestamp ?? -1),
    }),
  });
  const harness = lifecycleHarness(root, [adapter]);

  harness.lifecycle.start();

  assert.deepEqual(adapter.readStateCalls, [10]);
  assert.ok(harness.logger.debugMessages.includes([
    "Authenticated identity",
    "username: Dalkoniow",
    "source: sidebar-member-link",
  ].join("\n")));
  assert.ok(harness.logger.debugMessages.includes([
    "Player context",
    "localUsername: Dalkoniow",
    "localPosition: bottom",
    "localColor: white",
    "opponentUsername: varaa2",
    "opponentPosition: top",
    "opponentColor: black",
  ].join("\n")));
  assert.ok(harness.logger.debugMessages.includes([
    "Clock context",
    "localTime: 04:58",
    "opponentTime: 05:00",
  ].join("\n")));
  assert.ok(harness.logger.debugMessages.includes([
    "Game state summary",
    "localUsername: Dalkoniow",
    "localColor: white",
    "localTime: 04:58",
    "localPieces: 1",
    "localMissing: 15",
    "opponentUsername: varaa2",
    "opponentColor: black",
    "opponentTime: 05:00",
    "opponentPieces: 0",
    "opponentMissing: 16",
  ].join("\n")));
});

test("HUMAN_LIVE allows Stockfish while preserving authoritative chess tracking", () => {
  const root = mutableRoot(boardNode());
  const order: string[] = [];
  const adapter = new FakeAdapter({ name: "A", order, snapshot: chessSnapshot([], 10) });
  const engine = new FakeEngineController();
  const harness = lifecycleHarness(root, [adapter], {
    modeProvider: () => "HUMAN_LIVE",
    engineControllerFactory: () => engine,
    urlProvider: () => "https://www.chess.com/game/live/173460826098",
  });

  harness.lifecycle.start();
  adapter.handlers?.onSnapshot?.(chessSnapshot(["e4"], 20));

  assert.equal(engine.startCalls, 1);
  assert.equal(engine.analyzeCalls.length >= 1, true);
  assert.equal(
    harness.logger.infoMessages.filter((message) => (
      message.startsWith("Chess move committed")
    )).length,
    1,
  );
});

test("overlay reflects tracking, clocks, history, and mode from the authoritative lifecycle state", () => {
  const root = mutableRoot(boardNode());
  const order: string[] = [];
  const overlay = new FakeOverlayController();
  const adapter = new FakeAdapter({
    name: "A",
    order,
    snapshot: chessSnapshot([], 10),
    stateProvider: (timestamp) => ({
      ...onlineState(chessSnapshot([], timestamp ?? 10)),
      clocks: {
        white: "09:58",
        black: "08:59",
        activeColor: "white",
        timestamp: timestamp ?? -1,
      },
      players: availablePlayers("black", "bottom", timestamp ?? -1),
    }),
  });
  const harness = lifecycleHarness(root, [adapter], {
    modeProvider: () => "ANALYSIS",
    overlayControllerFactory: () => overlay,
    urlProvider: () => "https://www.chess.com/game/live/173460826098",
  });

  harness.lifecycle.start();
  adapter.handlers?.onSnapshot?.(chessSnapshot(["e4"], 20));

  const latest = overlay.updates.at(-1);
  assert.ok(latest);
  assert.equal(latest.connection, "CONNECTED");
  assert.equal(latest.mode, "ANALYSIS");
  assert.deepEqual(latest.game, { detected: true, gameId: "173460826098" });
  assert.equal(latest.localColor, "black");
  assert.equal(latest.turn, "black");
  assert.deepEqual(latest.clocks, {
    localTime: "08:59",
    opponentTime: "09:58",
  });
  assert.equal(latest.chess.status, "tracking");
  assert.equal(latest.chess.historyLength, 1);
  assert.match(latest.chess.fen ?? "", / b /);
  assert.equal(latest.reconstruction, "idle");
});

test("overlay mode selection updates the effective mode source of truth and refreshes the lifecycle state", () => {
  const root = mutableRoot(boardNode());
  root.documentElement.setAttribute(BOARDRELAY_MODE_ATTRIBUTE, "HUMAN_LIVE");
  const order: string[] = [];
  const overlay = new FakeOverlayController();
  const engine = new FakeEngineController();
  const adapter = new FakeAdapter({
    name: "A",
    order,
    snapshot: chessSnapshot([], 10),
    stateProvider: (timestamp) => ({
      ...onlineState(chessSnapshot([], timestamp ?? 10)),
      players: availablePlayers("white", "bottom", timestamp ?? -1),
    }),
  });
  const harness = lifecycleHarness(root, [adapter], {
    engineControllerFactory: () => engine,
    overlayControllerFactory: (
      _root,
      _logger,
      options?: BoardRelayOverlayControllerOptions,
    ) => {
      overlay.onModeChange = options?.onModeChange ?? null;
      return overlay;
    },
    urlProvider: () => "https://www.chess.com/game/live/173460826098",
  });

  harness.lifecycle.start();
  const applied = overlay.requestMode("BOT");

  assert.equal(applied, "BOT");
  assert.equal(root.documentElement.getAttribute(BOARDRELAY_MODE_ATTRIBUTE), "BOT");
  assert.equal(overlay.updates.at(-1)?.mode, "BOT");
  assert.equal(engine.startCalls, 1);
  assert.equal(engine.analyzeCalls.length >= 1, true);
});

test("overlay shows reconstruction-required and waiting-history without inventing a FEN", () => {
  const root = mutableRoot(boardNode());
  const order: string[] = [];
  const overlay = new FakeOverlayController();
  const adapter = new FakeAdapter({
    name: "A",
    order,
    snapshot: chessSnapshot(["e4"], 10),
  });
  const harness = lifecycleHarness(root, [adapter], {
    modeProvider: () => "ANALYSIS",
    overlayControllerFactory: () => overlay,
    urlProvider: () => "https://www.chess.com/game/live/173460826098",
  });

  harness.lifecycle.start();

  const latest = overlay.updates.at(-1);
  assert.ok(latest);
  assert.equal(latest.chess.status, "reconstruction-required");
  assert.equal(latest.chess.fen, null);
  assert.equal(latest.reconstruction, "waiting-history");
});

test("ANALYSIS mode starts one persistent engine and submits only new authoritative FENs", () => {
  const root = mutableRoot(boardNode());
  const order: string[] = [];
  const engine = new FakeEngineController();
  let mode: AppMode = "ANALYSIS";
  const adapter = new FakeAdapter({ name: "A", order, snapshot: chessSnapshot([], 10) });
  const harness = lifecycleHarness(root, [adapter], {
    modeProvider: () => mode,
    engineControllerFactory: () => engine,
    urlProvider: () => "https://www.chess.com/game/live/173460826098",
  });

  harness.lifecycle.start();
  const afterE4 = chessSnapshot(["e4"], 20);
  adapter.handlers?.onSnapshot?.(afterE4);
  adapter.handlers?.onSnapshot?.(chessSnapshot(["e4"], 30));
  const initialFen = new Chess().fen();
  const afterE4Fen = (() => {
    const chess = new Chess();
    chess.move("e4");
    return chess.fen();
  })();

  assert.equal(engine.startCalls, 1);
  assert.equal(engine.analyzeCalls.length, 2);
  assert.equal(engine.analyzeCalls[0], initialFen);
  assert.equal(engine.analyzeCalls[1], afterE4Fen);

  mode = "HUMAN_LIVE";
  adapter.handlers?.onSnapshot?.(chessSnapshot(["e4"], 40));

  assert.equal(engine.startCalls, 1);
  assert.equal(engine.stopCalls, 0);
  assert.equal(engine.analyzeCalls.length, 2);
});

test("overlay updates engine status and visible engine result in TRAINING mode", () => {
  const root = mutableRoot(boardNode());
  const order: string[] = [];
  const overlay = new FakeOverlayController();
  const engine = new FakeEngineController();
  const adapter = new FakeAdapter({ name: "A", order, snapshot: chessSnapshot([], 10) });
  const harness = lifecycleHarness(root, [adapter], {
    modeProvider: () => "TRAINING",
    overlayControllerFactory: () => overlay,
    engineControllerFactory: () => engine,
    urlProvider: () => "https://www.chess.com/game/live/173460826098",
  });

  harness.lifecycle.start();

  assert.ok(overlay.updates.some((update) => update.engine.status === "ready"));
});

test("completed engine results reach the overlay with the final bestmove", () => {
  const root = mutableRoot(boardNode());
  const order: string[] = [];
  const overlay = new FakeOverlayController();
  const engine = new FakeEngineController();
  const adapter = new FakeAdapter({ name: "A", order, snapshot: chessSnapshot([], 10) });
  const harness = lifecycleHarness(root, [adapter], {
    modeProvider: () => "ANALYSIS",
    overlayControllerFactory: () => overlay,
    engineControllerFactory: () => engine,
    urlProvider: () => "https://www.chess.com/game/live/173460826098",
  });

  harness.lifecycle.start();
  adapter.handlers?.onSnapshot?.(chessSnapshot(["d4"], 20));

  const analysisId = "analysis-final";
  const positionId = "position-final";
  const fen = new Chess().move("d4").after;
  engine.callbacks?.onStatusChange?.("analyzing");
  engine.callbacks?.onResult({
    analysisId,
    positionId,
    fen,
    status: "partial",
    depth: 18,
    score: { type: "cp", cp: -37 },
    pv: ["e7e5"],
    bestmove: null,
    ponder: null,
  });
  engine.callbacks?.onStatusChange?.("ready");
  engine.callbacks?.onResult({
    analysisId,
    positionId,
    fen,
    status: "completed",
    depth: 18,
    score: { type: "cp", cp: -37 },
    pv: ["e7e5"],
    bestmove: "e7e5",
    ponder: "g1f3",
  });

  const latest = overlay.updates.at(-1);
  assert.ok(latest);
  assert.equal(latest.engine.status, "ready");
  assert.equal(latest.engine.analysisStatus, "completed");
  assert.equal(latest.engine.analysisId, analysisId);
  assert.equal(latest.engine.positionId, positionId);
  assert.equal(latest.engine.bestmove, "e7e5");
  assert.deepEqual(latest.engine.pv, ["e7e5"]);
  assert.equal(latest.engine.blockedReason, null);
});

test("a new authoritative position clears the previous engine result immediately and rejects stale late results", () => {
  const root = mutableRoot(boardNode());
  const order: string[] = [];
  const overlay = new FakeOverlayController();
  const engine = new FakeEngineController();
  const adapter = new FakeAdapter({ name: "A", order, snapshot: chessSnapshot([], 10) });
  const harness = lifecycleHarness(root, [adapter], {
    modeProvider: () => "ANALYSIS",
    overlayControllerFactory: () => overlay,
    engineControllerFactory: () => engine,
    urlProvider: () => "https://www.chess.com/game/live/173727063302",
  });

  const afterE4 = new Chess();
  afterE4.move("e4");
  const fenA = afterE4.fen();
  afterE4.move("e5");
  const fenB = afterE4.fen();

  harness.lifecycle.start();
  adapter.handlers?.onSnapshot?.(chessSnapshot(["e4"], 20));

  engine.callbacks?.onStatusChange?.("analyzing");
  engine.callbacks?.onResult(engineResult({
    analysisId: "analysis-a",
    positionId: "position-a",
    fen: fenA,
    status: "completed",
    depth: 15,
    score: { type: "cp", cp: -31 },
    pv: ["e7e6", "d2d4"],
    bestmove: "e7e6",
  }));

  let latest = overlay.updates.at(-1);
  assert.ok(latest);
  assert.equal(latest.engine.bestmove, "e7e6");
  assert.deepEqual(latest.engine.pv, ["e7e6", "d2d4"]);

  adapter.handlers?.onSnapshot?.(chessSnapshot(["e4", "e5"], 30));

  latest = overlay.updates.at(-1);
  assert.ok(latest);
  assert.equal(latest.chess.fen, fenB);
  assert.equal(latest.engine.analysisId, null);
  assert.equal(latest.engine.positionId, null);
  assert.equal(latest.engine.depth, null);
  assert.equal(latest.engine.scoreCp, null);
  assert.equal(latest.engine.bestmove, null);
  assert.deepEqual(latest.engine.pv, []);

  engine.callbacks?.onResult(engineResult({
    analysisId: "analysis-a",
    positionId: "position-a",
    fen: fenA,
    status: "completed",
    depth: 15,
    score: { type: "cp", cp: -31 },
    pv: ["e7e6", "d2d4"],
    bestmove: "e7e6",
  }));

  latest = overlay.updates.at(-1);
  assert.ok(latest);
  assert.equal(latest.chess.fen, fenB);
  assert.equal(latest.engine.analysisId, null);
  assert.equal(latest.engine.bestmove, null);
  assert.deepEqual(latest.engine.pv, []);
  assert.ok(harness.logger.warnMessages.some((message) => message.includes("stale-result-rejected")));
});

test("engine result binding rejects mismatched ids, mismatched fen, and illegal moves before overlay update", () => {
  const root = mutableRoot(boardNode());
  const order: string[] = [];
  const overlay = new FakeOverlayController();
  const engine = new FakeEngineController();
  const adapter = new FakeAdapter({ name: "A", order, snapshot: chessSnapshot([], 10) });
  const harness = lifecycleHarness(root, [adapter], {
    modeProvider: () => "ANALYSIS",
    overlayControllerFactory: () => overlay,
    engineControllerFactory: () => engine,
    urlProvider: () => "https://www.chess.com/game/live/173727063302",
  });

  const chess = new Chess();
  chess.move("e4");
  chess.move("e5");
  const fenB = chess.fen();
  const fenA = new Chess().move("e4").after;

  harness.lifecycle.start();
  adapter.handlers?.onSnapshot?.(chessSnapshot(["e4"], 20));
  adapter.handlers?.onSnapshot?.(chessSnapshot(["e4", "e5"], 30));

  engine.callbacks?.onStatusChange?.("analyzing");
  engine.callbacks?.onResult(engineResult({
    analysisId: "analysis-b",
    positionId: "position-b",
    fen: fenB,
    status: "partial",
    depth: 12,
    score: { type: "cp", cp: 14 },
    pv: ["d2d4", "d7d5"],
  }));

  let latest = overlay.updates.at(-1);
  assert.ok(latest);
  assert.equal(latest.engine.analysisId, "analysis-b");
  assert.equal(latest.engine.positionId, "position-b");
  assert.deepEqual(latest.engine.pv, ["d2d4", "d7d5"]);

  engine.callbacks?.onResult(engineResult({
    analysisId: "analysis-old",
    positionId: "position-b",
    fen: fenB,
    status: "completed",
    depth: 16,
    score: { type: "cp", cp: 21 },
    pv: ["d2d4"],
    bestmove: "d2d4",
  }));
  engine.callbacks?.onResult(engineResult({
    analysisId: "analysis-b",
    positionId: "position-old",
    fen: fenB,
    status: "completed",
    depth: 16,
    score: { type: "cp", cp: 21 },
    pv: ["d2d4"],
    bestmove: "d2d4",
  }));
  engine.callbacks?.onResult(engineResult({
    analysisId: "analysis-b",
    positionId: "position-b",
    fen: fenA,
    status: "completed",
    depth: 16,
    score: { type: "cp", cp: 21 },
    pv: ["e7e6"],
    bestmove: "e7e6",
  }));
  engine.callbacks?.onResult(engineResult({
    analysisId: "analysis-b",
    positionId: "position-b",
    fen: fenB,
    status: "completed",
    depth: 16,
    score: { type: "cp", cp: 21 },
    pv: ["e7e6", "d2d4"],
    bestmove: "e7e6",
  }));

  latest = overlay.updates.at(-1);
  assert.ok(latest);
  assert.equal(latest.engine.analysisStatus, "partial");
  assert.equal(latest.engine.analysisId, "analysis-b");
  assert.equal(latest.engine.positionId, "position-b");
  assert.equal(latest.engine.bestmove, null);
  assert.deepEqual(latest.engine.pv, ["d2d4", "d7d5"]);
  assert.ok(harness.logger.warnMessages.some((message) => message.includes("analysisId-mismatch")));
  assert.ok(harness.logger.warnMessages.some((message) => message.includes("positionId-mismatch")));
  assert.ok(harness.logger.warnMessages.some((message) => message.includes("fen-mismatch")));
  assert.ok(harness.logger.warnMessages.some((message) => message.includes("engine-result-legality-rejected")));
});

test("an engine error on a new position does not restore stale previous-position analysis", () => {
  const root = mutableRoot(boardNode());
  const order: string[] = [];
  const overlay = new FakeOverlayController();
  const engine = new FakeEngineController();
  const adapter = new FakeAdapter({ name: "A", order, snapshot: chessSnapshot([], 10) });
  const harness = lifecycleHarness(root, [adapter], {
    modeProvider: () => "ANALYSIS",
    overlayControllerFactory: () => overlay,
    engineControllerFactory: () => engine,
    urlProvider: () => "https://www.chess.com/game/live/173727063302",
  });

  harness.lifecycle.start();
  adapter.handlers?.onSnapshot?.(chessSnapshot(["e4"], 20));

  engine.callbacks?.onResult(engineResult({
    analysisId: "analysis-a",
    positionId: "position-a",
    fen: new Chess().move("e4").after,
    status: "completed",
    depth: 15,
    score: { type: "cp", cp: -31 },
    pv: ["e7e6", "d2d4"],
    bestmove: "e7e6",
  }));

  adapter.handlers?.onSnapshot?.(chessSnapshot(["e4", "e5"], 30));
  engine.callbacks?.onError?.(new Error("background host disconnected after new position"));

  const latest = overlay.updates.at(-1);
  assert.ok(latest);
  assert.equal(latest.engine.status, "error");
  assert.equal(latest.engine.analysisId, null);
  assert.equal(latest.engine.positionId, null);
  assert.equal(latest.engine.depth, null);
  assert.equal(latest.engine.scoreCp, null);
  assert.equal(latest.engine.bestmove, null);
  assert.deepEqual(latest.engine.pv, []);
});

test("clock-only updates refresh overlay clocks without changing FEN, history, or chess tracking", () => {
  const root = mutableRoot(boardNode());
  const order: string[] = [];
  const overlay = new FakeOverlayController();
  const spyChess = new SpyChessGameState();
  const snapshot = chessSnapshot(["e4"], 10);
  const adapter = new FakeAdapter({
    name: "A",
    order,
    snapshot,
    stateProvider: (timestamp) => ({
      ...onlineState(snapshot),
      clocks: {
        white: "10:00",
        black: "09:59",
        activeColor: "black",
        timestamp: timestamp ?? 10,
      },
      players: availablePlayers("black", "bottom", timestamp ?? 10),
    }),
  });
  const harness = lifecycleHarness(root, [adapter], {
    overlayControllerFactory: () => overlay,
    chessGameStateFactory: () => spyChess,
    urlProvider: () => "https://www.chess.com/game/live/173460826098",
  });

  harness.lifecycle.start();
  const before = overlay.updates.at(-1);
  assert.ok(before);
  const observeCallsBefore = spyChess.observeCalls.length;

  adapter.handlers?.onClock?.({
    white: "10:00",
    black: "09:54",
    activeColor: "black",
    timestamp: 20,
  });

  const after = overlay.updates.at(-1);
  assert.ok(after);
  assert.deepEqual(after.clocks, {
    localTime: "09:54",
    opponentTime: "10:00",
  });
  assert.equal(after.turn, "black");
  assert.equal(after.chess.fen, before.chess.fen);
  assert.equal(after.chess.historyLength, before.chess.historyLength);
  assert.equal(spyChess.observeCalls.length, observeCallsBefore);
});

test("continuous active clock countdowns update overlay without mutating chess or engine state", () => {
  const root = mutableRoot(boardNode());
  const order: string[] = [];
  const overlay = new FakeOverlayController();
  const spyChess = new SpyChessGameState();
  const engine = new FakeEngineController();
  const snapshot = chessSnapshot([], 10);
  const adapter = new FakeAdapter({
    name: "A",
    order,
    snapshot,
    stateProvider: (timestamp) => ({
      ...onlineState(snapshot),
      clocks: {
        white: "08:35",
        black: "09:46",
        activeColor: "white",
        timestamp: timestamp ?? 10,
      },
      players: availablePlayers("white", "bottom", timestamp ?? 10),
    }),
  });
  const harness = lifecycleHarness(root, [adapter], {
    modeProvider: () => "ANALYSIS",
    engineControllerFactory: () => engine,
    overlayControllerFactory: () => overlay,
    chessGameStateFactory: () => spyChess,
    urlProvider: () => "https://www.chess.com/game/live/173460826098",
  });

  harness.lifecycle.start();
  const initialOverlay = overlay.updates.at(-1);
  assert.ok(initialOverlay);
  const observeCallsBefore = spyChess.observeCalls.length;
  const analyzeCallsBefore = engine.analyzeCalls.length;

  // Active clock ticks: 08:34 -> 08:33 -> 08:32
  const ticks = ["08:34", "08:33", "08:32"];
  for (let i = 0; i < ticks.length; i++) {
    const time = ticks[i]!;
    adapter.handlers?.onClock?.({
      white: time,
      black: "09:46",
      activeColor: "white",
      timestamp: 20 + i * 10,
    });

    const currentOverlay = overlay.updates.at(-1);
    assert.ok(currentOverlay);
    assert.deepEqual(currentOverlay.clocks, {
      localTime: time,
      opponentTime: "09:46",
    });
    assert.equal(currentOverlay.turn, "white");
    assert.equal(currentOverlay.localColor, "white");
    assert.equal(currentOverlay.chess.fen, initialOverlay.chess.fen);
    assert.equal(currentOverlay.chess.historyLength, initialOverlay.chess.historyLength);
  }

  // Zero additional observe or engine analysis calls
  assert.equal(spyChess.observeCalls.length, observeCallsBefore);
  assert.equal(engine.analyzeCalls.length, analyzeCallsBefore);
  assert.equal(engine.stopCalls, 0);
});

test("reconstruction-required snapshots never trigger Stockfish analysis", () => {
  const root = mutableRoot(boardNode());
  const order: string[] = [];
  const engine = new FakeEngineController();
  const adapter = new FakeAdapter({
    name: "A",
    order,
    snapshot: chessSnapshot(["e4"], 10),
  });
  const harness = lifecycleHarness(root, [adapter], {
    modeProvider: () => "ANALYSIS",
    engineControllerFactory: () => engine,
    urlProvider: () => "https://www.chess.com/game/live/173460826098",
  });

  harness.lifecycle.start();

  assert.equal(engine.startCalls, 0);
  assert.deepEqual(engine.analyzeCalls, []);
});

test("overlay failure is isolated and does not interrupt lifecycle tracking", () => {
  const root = mutableRoot(boardNode());
  const order: string[] = [];
  const overlay = new FakeOverlayController();
  overlay.throwOnUpdateCall = 2;
  const adapter = new FakeAdapter({ name: "A", order, snapshot: chessSnapshot([], 10) });
  const harness = lifecycleHarness(root, [adapter], {
    overlayControllerFactory: () => overlay,
    urlProvider: () => "https://www.chess.com/game/live/173460826098",
  });

  harness.lifecycle.start();
  adapter.handlers?.onSnapshot?.(chessSnapshot(["e4"], 20));

  assert.ok(harness.logger.errorMessages.includes(
    "Overlay update failed: overlay update boom",
  ));
  assert.ok(harness.logger.infoMessages.some((message) => (
    message.startsWith("Chess move committed\nsan: e4")
  )));
});

test("same-board SPA snapshots refresh a local player changing from White to Black", () => {
  const root = mutableRoot(boardNode());
  const order: string[] = [];
  const initial = createBoardSnapshot([wp("d2")], 10);
  const adapter = new FakeAdapter({
    name: "A",
    order,
    snapshot: initial,
    stateProvider: (timestamp) => {
      const state = onlineState(initial);
      return timestamp === 20
        ? {
            ...state,
            clocks: {
              white: "10:00",
              black: "09:57",
              activeColor: "black",
              timestamp,
            },
            players: availablePlayers("black", "top", timestamp),
          }
        : {
            ...state,
            players: availablePlayers("white", "bottom", timestamp ?? -1),
          };
    },
  });
  let url = "https://www.chess.com/game/live/111";
  const harness = lifecycleHarness(root, [adapter], { urlProvider: () => url });

  harness.lifecycle.start();
  url = "https://www.chess.com/game/live/222";
  adapter.handlers?.onSnapshot?.(createBoardSnapshot([
    { color: "black", type: "pawn", square: "d7" },
  ], 20));

  assert.deepEqual(adapter.readStateCalls, [10, 20]);
  assert.equal(adapter.connectCalls, 1);
  assert.equal(adapter.disconnectCalls, 0);
  assert.ok(harness.logger.debugMessages.includes([
    "Player context",
    "localUsername: Dalkoniow",
    "localPosition: top",
    "localColor: black",
    "opponentUsername: varaa2",
    "opponentPosition: bottom",
    "opponentColor: white",
  ].join("\n")));
  assert.ok(harness.logger.debugMessages.includes([
    "Game state summary",
    "localUsername: Dalkoniow",
    "localColor: black",
    "localTime: 09:57",
    "localPieces: 1",
    "localMissing: 15",
    "opponentUsername: varaa2",
    "opponentColor: white",
    "opponentTime: 10:00",
    "opponentPieces: 0",
    "opponentMissing: 16",
  ].join("\n")));
});

test("an ambiguous clock color preserves raw clocks and blocks relative diagnostics", () => {
  const root = mutableRoot(boardNode());
  const order: string[] = [];
  const snapshot = createBoardSnapshot([wp("d2")], 10);
  const mismatch = {
    kind: "ambiguous-clock-color",
    position: "bottom",
  } as const;
  const adapter = new FakeAdapter({
    name: "A",
    order,
    snapshot,
    stateProvider: (timestamp) => {
      const state = onlineState(snapshot);
      return {
        ...state,
        players: {
          ...availablePlayers("white", "bottom", timestamp ?? -1),
          local: {
            ...availablePlayers("white", "bottom", timestamp ?? -1).local,
            color: null,
          },
          mismatches: [mismatch],
        },
      };
    },
  });
  const harness = lifecycleHarness(root, [adapter]);

  harness.lifecycle.start();

  assert.ok(harness.logger.infoMessages.includes("Clock white: 04:58"));
  assert.ok(harness.logger.infoMessages.includes("Clock black: 05:00"));
  assert.ok(harness.logger.warnMessages.includes([
    "Player context mismatch",
    "kind: ambiguous-clock-color",
    "position: bottom",
  ].join("\n")));
  assert.ok(harness.logger.debugMessages.includes(
    "Clock context unavailable: player-context-mismatch",
  ));
  assert.ok(harness.logger.debugMessages.includes(
    "Game state summary unavailable: player-context-mismatch",
  ));
});

test("reports captured-pieces disagreement as a secondary state mismatch", () => {
  const root = mutableRoot(boardNode());
  const order: string[] = [];
  const snapshot = createBoardSnapshot([
    { color: "white", type: "king", square: "e1" },
    { color: "black", type: "king", square: "e8" },
  ], 10);
  const adapter = new FakeAdapter({
    name: "A",
    order,
    snapshot,
    capturedPieces: {
      groups: [
        { pieces: [], score: null },
        { pieces: [], score: null },
      ],
      timestamp: 10,
    },
  });
  const harness = lifecycleHarness(root, [adapter]);

  harness.lifecycle.start();

  const mismatch = harness.logger.warnMessages.find((message) => message.startsWith("State mismatch"));
  assert.notEqual(mismatch, undefined);
  assert.match(mismatch ?? "", /board snapshot: white=1 black=1 total=2/);
  assert.match(mismatch ?? "", /captured-pieces DOM: none/);
  assert.match(mismatch ?? "", /secondary signal; DOM may lag/);
});

test("coalesces SPA mutation bursts and connects only when a board appears", () => {
  const root = mutableRoot(null);
  const order: string[] = [];
  const adapter = new FakeAdapter({ name: "A", order });
  const harness = lifecycleHarness(root, [adapter]);

  harness.lifecycle.start();
  assert.equal(adapter.connectCalls, 0);

  root.board = boardNode();
  harness.observer.dirty();
  harness.observer.dirty();
  harness.observer.dirty();

  assert.equal(harness.runtime.pendingCount, 1);
  assert.deepEqual(harness.runtime.scheduledDelays, [DEFAULT_LIFECYCLE_RECONCILE_MS]);
  harness.runtime.flush();
  assert.equal(adapter.connectCalls, 1);

  harness.observer.dirty();
  harness.runtime.flush();
  assert.equal(adapter.connectCalls, 1);
  assert.equal(adapter.disconnectCalls, 0);
});

test("does not restart the adapter during repeated mutations on the same game board", () => {
  const root = mutableRoot(boardNode());
  const order: string[] = [];
  const adapter = new FakeAdapter({ name: "A", order });
  const harness = lifecycleHarness(root, [adapter]);

  harness.lifecycle.start();
  for (let index = 0; index < 25; index++) {
    harness.observer.dirty();
    harness.runtime.flush();
  }

  assert.equal(adapter.connectCalls, 1);
  assert.equal(adapter.disconnectCalls, 0);
  assert.equal(
    harness.logger.infoMessages.some((message) => message.startsWith("Adapter stopped:")),
    false,
  );
});

test("disconnects a removed board and starts a later SPA board", () => {
  const boardA = boardNode();
  const boardB = boardNode();
  const root = mutableRoot(boardA);
  const order: string[] = [];
  const adapterA = new FakeAdapter({ name: "A", order });
  const adapterB = new FakeAdapter({ name: "B", order });
  const harness = lifecycleHarness(root, [adapterA, adapterB]);

  harness.lifecycle.start();
  root.board = null;
  harness.observer.dirty();
  harness.runtime.flush();
  assert.equal(adapterA.disconnectCalls, 1);
  assert.ok(harness.logger.infoMessages.includes("Adapter stopped: board removed"));

  root.board = boardB;
  harness.observer.dirty();
  harness.runtime.flush();

  assert.equal(adapterB.connectCalls, 1);
  assert.deepEqual(order, ["connect:A", "disconnect:A", "connect:B"]);
});

test("replaces a board by disconnecting the old adapter before connecting the new one", () => {
  const root = mutableRoot(boardNode());
  const order: string[] = [];
  const adapterA = new FakeAdapter({ name: "A", order });
  const adapterB = new FakeAdapter({ name: "B", order });
  const harness = lifecycleHarness(root, [adapterA, adapterB]);

  harness.lifecycle.start();
  const staleHandlers = adapterA.handlers;
  root.board = boardNode();
  harness.observer.dirty();
  harness.runtime.flush();

  assert.deepEqual(order, ["connect:A", "disconnect:A", "connect:B"]);
  assert.ok(harness.logger.infoMessages.includes("Adapter stopped: board replaced"));

  const resyncCount = harness.logger.warnMessages.length;
  const staleSnapshotReads = adapterA.readStateCalls.length;
  staleHandlers?.onResync?.(createBoardSnapshot([wp("d4")], 20));
  staleHandlers?.onSnapshot?.(createBoardSnapshot([wp("e4")], 21));
  assert.equal(harness.logger.warnMessages.length, resyncCount);
  assert.equal(adapterA.readStateCalls.length, staleSnapshotReads);
});

test("stops the root observer, pending reconcile, and active adapter cleanly", () => {
  const root = mutableRoot(boardNode());
  const order: string[] = [];
  const adapter = new FakeAdapter({ name: "A", order });
  const harness = lifecycleHarness(root, [adapter]);

  harness.lifecycle.start();
  harness.observer.dirty();
  assert.equal(harness.runtime.pendingCount, 1);

  harness.lifecycle.stop();
  harness.lifecycle.stop();

  assert.equal(harness.observer.disconnected, true);
  assert.equal(harness.runtime.pendingCount, 0);
  assert.equal(harness.runtime.cancelled, 1);
  assert.equal(adapter.disconnectCalls, 1);
  assert.ok(harness.logger.infoMessages.includes("Adapter stopped: lifecycle stopped"));

  harness.observer.dirty();
  assert.equal(harness.runtime.pendingCount, 0);
});

test("continues cleanup when cancelling a pending reconcile throws", () => {
  const root = mutableRoot(boardNode());
  const order: string[] = [];
  const adapter = new FakeAdapter({ name: "A", order });
  const harness = lifecycleHarness(root, [adapter]);

  harness.lifecycle.start();
  harness.observer.dirty();
  harness.runtime.cancelError = new Error("cancel boom");

  assert.doesNotThrow(() => harness.lifecycle.stop());
  assert.equal(harness.observer.disconnected, true);
  assert.equal(adapter.disconnectCalls, 1);
  assert.ok(harness.logger.errorMessages.includes("Lifecycle cancel failed: cancel boom"));
});

test("disconnects a partially created root observer when observe throws", () => {
  const root = mutableRoot(null);
  const runtime = new LifecycleManualRuntime();
  const logger = new LifecycleLogger();
  let disconnected = false;
  const observerFactory: MutationObserverFactory = () => ({
    observe(): void { throw new Error("root observe boom"); },
    disconnect(): void { disconnected = true; },
  });
  const lifecycle = new ChessComOnlineLifecycle({
    root,
    runtime,
    logger,
    observerFactory,
    adapterFactory: () => { throw new Error("adapter must not be created"); },
  });

  assert.equal(lifecycle.start(), false);
  assert.equal(disconnected, true);
  assert.ok(logger.errorMessages.includes("Lifecycle start failed: root observe boom"));
});

test("retains a partially created root observer until failed cleanup can be retried", () => {
  const root = mutableRoot(null);
  const runtime = new LifecycleManualRuntime();
  const logger = new LifecycleLogger();
  let disconnectCalls = 0;
  const observerFactory: MutationObserverFactory = () => ({
    observe(): void { throw new Error("root observe boom"); },
    disconnect(): void {
      disconnectCalls++;
      if (disconnectCalls === 1) throw new Error("root cleanup boom");
    },
  });
  const lifecycle = new ChessComOnlineLifecycle({
    root,
    runtime,
    logger,
    observerFactory,
    adapterFactory: () => { throw new Error("adapter must not be created"); },
  });

  assert.equal(lifecycle.start(), false);
  assert.equal(disconnectCalls, 1);
  assert.ok(logger.errorMessages.includes(
    "Lifecycle observer cleanup failed: root cleanup boom",
  ));
  assert.equal(lifecycle.stop(), true);
  assert.equal(disconnectCalls, 2);
});

test("continues connecting when the diagnostic clock initially fails", () => {
  const root = mutableRoot(boardNode());
  const order: string[] = [];
  const adapter = new FakeAdapter({ name: "A", order });
  let clockCalls = 0;
  const harness = lifecycleHarness(root, [adapter], {
    now: () => {
      clockCalls++;
      if (clockCalls === 1) throw new Error("clock boom");
      return 500;
    },
    urlProvider: () => "https://www.chess.com/game/live/111",
  });

  assert.equal(harness.lifecycle.start(), true);
  assert.equal(adapter.connectCalls, 1);
  assert.ok(harness.logger.errorMessages.includes(
    "Game context clock initialization failed: clock boom",
  ));
  assert.ok(harness.logger.debugMessages.includes([
    "Game context",
    "url: /game/live/111",
    "gameId: 111",
    "boardInstance: 1",
    "observerInstance: 1",
    "observerAgeMs: 0",
  ].join("\n")));
});

test("reports connect and snapshot diagnostic failures and can retry", () => {
  const root = mutableRoot(boardNode());
  const order: string[] = [];
  const broken = new FakeAdapter({
    name: "broken",
    order,
    connectError: new Error("connect boom"),
  });
  const retry = new FakeAdapter({
    name: "retry",
    order,
    readError: new Error("clock boom"),
  });
  const harness = lifecycleHarness(root, [broken, retry]);

  harness.lifecycle.start();
  assert.ok(harness.logger.errorMessages.includes("Adapter connect failed: connect boom"));

  harness.observer.dirty();
  harness.runtime.flush();

  assert.equal(retry.connectCalls, 1);
  assert.ok(harness.logger.errorMessages.includes("Snapshot diagnostics failed: clock boom"));
});

test("quarantines a failed connection when its cleanup also fails", () => {
  const root = mutableRoot(boardNode());
  const order: string[] = [];
  const broken = new FakeAdapter({
    name: "broken",
    order,
    connectError: new Error("connect boom"),
    disconnectError: new Error("cleanup boom"),
  });
  const replacement = new FakeAdapter({ name: "replacement", order });
  const harness = lifecycleHarness(root, [broken, replacement]);

  harness.lifecycle.start();
  harness.observer.dirty();
  harness.runtime.flush();

  assert.equal(replacement.connectCalls, 0);
  assert.equal(broken.disconnectCalls, 2);
  assert.ok(harness.logger.errorMessages.includes("Adapter cleanup failed: cleanup boom"));
});

test("classifies cleanup after connect false without disconnecting twice", () => {
  const root = mutableRoot(boardNode());
  const order: string[] = [];
  const deferred = new FakeAdapter({
    name: "deferred",
    order,
    connectResult: false,
    disconnectError: new Error("cleanup boom"),
  });
  const harness = lifecycleHarness(root, [deferred]);

  harness.lifecycle.start();

  assert.equal(deferred.disconnectCalls, 1);
  assert.ok(harness.logger.errorMessages.includes("Adapter cleanup failed: cleanup boom"));
  assert.equal(
    harness.logger.errorMessages.some((message) => message.startsWith("Adapter connect failed")),
    false,
  );
});

test("reports a cleanup failure and does not connect a replacement concurrently", () => {
  const root = mutableRoot(boardNode());
  const order: string[] = [];
  const adapterA = new FakeAdapter({
    name: "A",
    order,
    disconnectError: new Error("disconnect boom"),
  });
  const adapterB = new FakeAdapter({ name: "B", order });
  const harness = lifecycleHarness(root, [adapterA, adapterB]);

  harness.lifecycle.start();
  root.board = boardNode();
  harness.observer.dirty();
  harness.runtime.flush();

  assert.ok(harness.logger.errorMessages.includes("Adapter disconnect failed: disconnect boom"));
  assert.equal(adapterB.connectCalls, 0);
});

test("retries active adapter cleanup on a second stop after disconnect throws", () => {
  const root = mutableRoot(boardNode());
  const order: string[] = [];
  const adapter = new FakeAdapter({
    name: "A",
    order,
    disconnectError: new Error("disconnect boom"),
  });
  const harness = lifecycleHarness(root, [adapter]);

  harness.lifecycle.start();
  harness.lifecycle.stop();
  harness.lifecycle.stop();

  assert.equal(adapter.disconnectCalls, 2);
});

test("reports full resync diagnostics only for the current adapter", () => {
  const root = mutableRoot(boardNode());
  const order: string[] = [];
  const adapter = new FakeAdapter({ name: "A", order });
  const harness = lifecycleHarness(root, [adapter]);

  harness.lifecycle.start();
  adapter.handlers?.onResync?.(createBoardSnapshot([wp("d4")], 20));

  assert.deepEqual(
    harness.logger.warnMessages.filter((message) => message.startsWith("Full resync:")),
    ["Full resync: 1 pieces"],
  );
});

test("quarantines a real adapter whose failed start cannot be cleaned up", () => {
  const board = boardNode();
  const root = {
    querySelector(selector: string): Element | null {
      if (selector === SELECTORS.BOARD_LAYOUT) return null;
      if (selector === SELECTORS.BOARD) return board;
      return null;
    },
  } as unknown as MutableLifecycleRoot;
  const runtime = new LifecycleManualRuntime();
  const rootObserver = rootObserverHarness();
  const logger = new LifecycleLogger();
  let boardObserverDisconnects = 0;
  const boardObserverFactory: MutationObserverFactory = () => ({
    observe(): void { throw new Error("board observe boom"); },
    disconnect(): void {
      boardObserverDisconnects++;
      throw new Error("board cleanup boom");
    },
  });
  const boardRuntime: MoveObserverRuntime = {
    now: () => 1,
    schedule: (callback) => { callback(); return 1; },
    cancel: () => undefined,
  };
  const order: string[] = [];
  const replacement = new FakeAdapter({ name: "replacement", order });
  let adapterConstructions = 0;
  const lifecycle = new ChessComOnlineLifecycle({
    root,
    observerFactory: rootObserver.factory,
    runtime,
    logger,
    adapterFactory: () => {
      adapterConstructions++;
      if (adapterConstructions === 1) {
        return new ChessComOnlineAdapter({
          root,
          observerFactory: boardObserverFactory,
          runtime: boardRuntime,
          logger,
        });
      }
      return replacement;
    },
  });

  assert.equal(lifecycle.start(), true);
  rootObserver.dirty();
  runtime.flush();

  assert.equal(adapterConstructions, 1);
  assert.equal(replacement.connectCalls, 0);
  assert.equal(boardObserverDisconnects, 3);
  assert.ok(logger.errorMessages.includes("Adapter cleanup failed: board cleanup boom"));
});

test("feeds each stable snapshot once into chess.js and reports a legal commit", () => {
  const root = mutableRoot(boardNode());
  const order: string[] = [];
  const initial = chessSnapshot([], 10);
  const adapter = new FakeAdapter({
    name: "A",
    order,
    snapshot: initial,
    stateProvider: (timestamp) => {
      const state = onlineState(initial);
      return {
        ...state,
        clocks: {
          ...state.clocks,
          activeColor: timestamp === 20 ? "black" : "white",
          timestamp: timestamp ?? -1,
        },
      };
    },
  });
  const harness = lifecycleHarness(root, [adapter]);

  harness.lifecycle.start();
  adapter.handlers?.onSnapshot?.(chessSnapshot(["e4"], 20));

  assert.equal(
    harness.logger.infoMessages.filter((message) => message.startsWith("Chess state initialized")).length,
    1,
  );
  assert.ok(harness.logger.infoMessages.includes([
    "Chess move committed",
    "san: e4",
    "uci: e2e4",
    `fen: ${new Chess().move("e4").after}`,
    "turn: black",
  ].join("\n")));
  assert.ok(harness.logger.debugMessages.some((message) => (
    message.startsWith("Chess state\nstatus: tracking")
    && message.includes("historyLength: 1")
  )));
});

test("tracks initial e4 e5 Nf3 through the real adapter and lifecycle chain", () => {
  const snapshots = [
    chessSnapshot([], 10),
    chessSnapshot(["e4"], 20),
    chessSnapshot(["e4", "e5"], 30),
    chessSnapshot(["e4", "e5", "Nf3"], 40),
  ] as const;
  const initial = snapshots[0];
  const board = mutableChessBoard(initial);
  const root = onlineRootForRealAdapter(board.element);
  const lifecycleRuntime = new LifecycleManualRuntime();
  const lifecycleObserver = rootObserverHarness();
  const boardRuntime = new BoardManualRuntime();
  const logger = new LifecycleLogger();
  const chessState = new SpyChessGameState();
  let chessStateFactoryCalls = 0;
  const boardObserver = { dirty: null as (() => void) | null };
  const boardObserverFactory: MutationObserverFactory = (onDirty) => {
    boardObserver.dirty = onDirty;
    return { observe(): void {}, disconnect(): void {} };
  };
  const lifecycle = new ChessComOnlineLifecycle({
    root,
    observerFactory: lifecycleObserver.factory,
    runtime: lifecycleRuntime,
    logger,
    urlProvider: () => "https://www.chess.com/game/live/173460826098",
    chessGameStateFactory: () => {
      chessStateFactoryCalls++;
      return chessState;
    },
    adapterFactory: () => new ChessComOnlineAdapter({
      root,
      observerFactory: boardObserverFactory,
      runtime: boardRuntime,
      logger,
    }),
  });

  assert.equal(lifecycle.start(), true);
  const initialState = chessState.getState();
  const historyLengths = [
    initialState.status === "tracking"
      ? initialState.historyLength
      : -1,
  ];
  for (const snapshot of snapshots.slice(1)) {
    board.setSnapshot(snapshot);
    const dirty = boardObserver.dirty;
    if (dirty === null) throw new Error("board observer not connected");
    dirty();
    boardRuntime.flush();
    const state = chessState.getState();
    historyLengths.push(state.status === "tracking" ? state.historyLength : -1);
  }

  assert.equal(chessState.observeCalls.length, 4);
  assert.equal(chessStateFactoryCalls, 1);
  assert.deepEqual(historyLengths, [0, 1, 2, 3]);
  assert.deepEqual(
    logger.infoMessages
      .filter((message) => message.startsWith("Chess move committed"))
      .map((message) => /^Chess move committed\nsan: ([^\n]+)/.exec(message)?.[1]),
    ["e4", "e5", "Nf3"],
  );
  assert.deepEqual(
    logger.infoMessages
      .filter((message) => message.startsWith("Chess observe invoked"))
      .map((message) => ({
        sequence: /snapshotSequence: (\d+)/.exec(message)?.[1],
        gameId: /gameId: ([^\n]+)/.exec(message)?.[1],
        boardInstance: /boardInstance: (\d+)/.exec(message)?.[1],
        status: /trackerStatusBefore: ([^\n]+)/.exec(message)?.[1],
        pieces: /pieceCount: (\d+)/.exec(message)?.[1],
      })),
    [
      { sequence: "1", gameId: "173460826098", boardInstance: "1", status: "idle", pieces: "32" },
      { sequence: "2", gameId: "173460826098", boardInstance: "1", status: "tracking", pieces: "32" },
      { sequence: "3", gameId: "173460826098", boardInstance: "1", status: "tracking", pieces: "32" },
      { sequence: "4", gameId: "173460826098", boardInstance: "1", status: "tracking", pieces: "32" },
    ],
  );
  assert.deepEqual(
    logger.infoMessages
      .filter((message) => message.startsWith("Chess observe completed"))
      .map((message) => ({
        sequence: /snapshotSequence: (\d+)/.exec(message)?.[1],
        status: /statusAfter: ([^\n]+)/.exec(message)?.[1],
        history: /historyLength: ([^\n]+)/.exec(message)?.[1],
        result: /resultKind: ([^\n]+)/.exec(message)?.[1],
      })),
    [
      { sequence: "1", status: "tracking", history: "0", result: "initialized" },
      { sequence: "2", status: "tracking", history: "1", result: "move-committed" },
      { sequence: "3", status: "tracking", history: "2", result: "move-committed" },
      { sequence: "4", status: "tracking", history: "3", result: "move-committed" },
    ],
  );
});

test("feeds each snapshot exactly once through the injectable chess state port", () => {
  const root = mutableRoot(boardNode());
  const order: string[] = [];
  const initial = chessSnapshot([], 10);
  const adapter = new FakeAdapter({ name: "A", order, snapshot: initial });
  const chessState = new SpyChessGameState();
  const harness = lifecycleHarness(root, [adapter], {
    chessGameStateFactory: () => chessState,
  });

  harness.lifecycle.start();
  const resync = chessSnapshot(["e4"], 20);
  adapter.handlers?.onResync?.(resync);
  adapter.handlers?.onSnapshot?.(resync);

  assert.equal(chessState.observeCalls.length, 2);
  assert.equal(chessState.observeCalls[0]?.snapshot, initial);
  assert.deepEqual(chessState.observeCalls[0]?.context, {});
  assert.equal(chessState.observeCalls[1]?.snapshot, resync);
  assert.deepEqual(chessState.observeCalls[1]?.context, { domTransition: "full-resync" });
});

test("isolates a chess update exception and continues DOM diagnostics", () => {
  const root = mutableRoot(boardNode());
  const order: string[] = [];
  const initial = chessSnapshot([], 10);
  const adapter = new FakeAdapter({ name: "A", order, snapshot: initial });
  const chessState = new SpyChessGameState();
  chessState.throwOnObserveCall = 2;
  const harness = lifecycleHarness(root, [adapter], {
    chessGameStateFactory: () => chessState,
  });

  harness.lifecycle.start();
  adapter.handlers?.onSnapshot?.(chessSnapshot(["e4"], 20));
  adapter.handlers?.onSnapshot?.(chessSnapshot(["e4"], 30));

  assert.ok(harness.logger.errorMessages.includes(
    "Chess state update failed: chess observe boom",
  ));
  assert.deepEqual(adapter.readStateCalls, [10, 20, 30]);
  assert.ok(harness.logger.infoMessages.some((message) => (
    message.startsWith("Chess move committed\nsan: e4")
  )));
});

test("correlates a DOM full resync by snapshot identity without double consumption", () => {
  const root = mutableRoot(boardNode());
  const order: string[] = [];
  const adapter = new FakeAdapter({ name: "A", order, snapshot: chessSnapshot([], 10) });
  const harness = lifecycleHarness(root, [adapter]);
  harness.lifecycle.start();

  const hydration = chessSnapshot(["e4", "e5"], 20);
  adapter.handlers?.onResync?.(hydration);
  adapter.handlers?.onSnapshot?.(hydration);
  adapter.handlers?.onSnapshot?.(hydration);

  assert.equal(
    harness.logger.warnMessages.filter((message) => (
      message.includes("Chess reconstruction required")
      && message.includes("reason: initialization-discontinuity")
    )).length,
    2,
  );
  assert.equal(
    harness.logger.warnMessages.filter((message) => message.startsWith("Full resync:")).length,
    1,
  );
});

test("does not transfer a full-resync marker to a different snapshot object", () => {
  const root = mutableRoot(boardNode());
  const order: string[] = [];
  const adapter = new FakeAdapter({ name: "A", order, snapshot: chessSnapshot([], 10) });
  const harness = lifecycleHarness(root, [adapter]);
  harness.lifecycle.start();

  const resyncSnapshot = chessSnapshot(["e4", "e5"], 20);
  const differentSnapshot = chessSnapshot(["e4", "e5"], 20);
  adapter.handlers?.onResync?.(resyncSnapshot);
  adapter.handlers?.onSnapshot?.(differentSnapshot);

  assert.ok(harness.logger.warnMessages.some((message) => (
    message.startsWith("Chess state desynchronized")
    && message.includes("no-legal-transition-matches-observed-board")
  )));
  assert.equal(
    harness.logger.warnMessages.some((message) => message.includes("initialization-discontinuity")),
    false,
  );
});

test("binds an unavailable game id but resets on a concrete A to B change", () => {
  const root = mutableRoot(boardNode());
  const order: string[] = [];
  const initial = chessSnapshot([], 10);
  const adapter = new FakeAdapter({ name: "A", order, snapshot: initial });
  let url = "https://www.chess.com/play/online";
  const harness = lifecycleHarness(root, [adapter], { urlProvider: () => url });

  harness.lifecycle.start();
  url = "https://www.chess.com/game/live/111";
  adapter.handlers?.onSnapshot?.(chessSnapshot(["e4"], 20));
  url = "https://www.chess.com/play/online";
  adapter.handlers?.onSnapshot?.(chessSnapshot(["e4"], 21));
  url = "https://www.chess.com/game/live/111";
  adapter.handlers?.onSnapshot?.(chessSnapshot(["e4", "e5"], 30));
  url = "https://www.chess.com/game/live/222";
  adapter.handlers?.onSnapshot?.(chessSnapshot([], 40));

  assert.equal(adapter.connectCalls, 1);
  assert.equal(adapter.disconnectCalls, 0);
  assert.equal(
    harness.logger.infoMessages.filter((message) => message.startsWith("Chess state initialized")).length,
    2,
  );
  assert.deepEqual(
    harness.logger.infoMessages
      .filter((message) => message.startsWith("Chess move committed"))
      .map((message) => /^Chess move committed\nsan: ([^\n]+)/.exec(message)?.[1]),
    ["e4", "e5"],
  );
  const summaries = harness.logger.debugMessages.filter((message) => (
    message.startsWith("Chess state\n")
  ));
  assert.match(summaries.at(-1) ?? "", /historyLength: 0/);
});

test("resets an incoherent unavailable session before binding its first concrete game id", () => {
  const root = mutableRoot(boardNode());
  const order: string[] = [];
  const midgame = chessSnapshot(["e4"], 10);
  const adapter = new FakeAdapter({ name: "A", order, snapshot: midgame });
  const chessState = new SpyChessGameState();
  let url = "https://www.chess.com/play/online";
  const harness = lifecycleHarness(root, [adapter], {
    chessGameStateFactory: () => chessState,
    urlProvider: () => url,
  });

  harness.lifecycle.start();
  assert.equal(chessState.getState().status, "reconstruction-required");
  const resetsBeforeBinding = chessState.resetCalls;
  chessState.operations.length = 0;

  url = "https://www.chess.com/game/live/111";
  adapter.handlers?.onSnapshot?.(chessSnapshot([], 20));

  assert.deepEqual(chessState.operations, ["reset", "observe"]);
  assert.equal(chessState.resetCalls, resetsBeforeBinding + 1);
  assert.equal(chessState.getState().status, "tracking");
  assert.ok(harness.logger.infoMessages.some((message) => (
    message.includes("reason: first-concrete-game-id-after-unreliable-state")
    && message.includes("gameId: 111")
  )));
});

test("reclassifies an incompatible tracking position when the first concrete game id appears", () => {
  const root = mutableRoot(boardNode());
  const order: string[] = [];
  const adapter = new FakeAdapter({ name: "A", order, snapshot: chessSnapshot([], 10) });
  let url = "https://www.chess.com/play/online";
  const harness = lifecycleHarness(root, [adapter], { urlProvider: () => url });

  harness.lifecycle.start();
  adapter.handlers?.onSnapshot?.(chessSnapshot(["e4"], 20));
  url = "https://www.chess.com/game/live/111";
  adapter.handlers?.onSnapshot?.(chessSnapshot([], 30));

  assert.equal(
    harness.logger.infoMessages.filter((message) => (
      message.startsWith("Chess state initialized")
    )).length,
    2,
  );
  assert.equal(
    harness.logger.warnMessages.some((message) => (
      message.startsWith("Chess state desynchronized")
    )),
    false,
  );
  const states = harness.logger.debugMessages.filter((message) => (
    message.startsWith("Chess state\n")
  ));
  assert.match(states.at(-1) ?? "", /historyLength: 0/);
});

test("resets chess state before consuming a concrete A to B snapshot", () => {
  const root = mutableRoot(boardNode());
  const order: string[] = [];
  const adapter = new FakeAdapter({ name: "A", order, snapshot: chessSnapshot([], 10) });
  const chessState = new SpyChessGameState();
  let url = "https://www.chess.com/game/live/111";
  const harness = lifecycleHarness(root, [adapter], {
    chessGameStateFactory: () => chessState,
    urlProvider: () => url,
  });

  harness.lifecycle.start();
  chessState.operations.length = 0;
  url = "https://www.chess.com/game/live/222";
  adapter.handlers?.onSnapshot?.(chessSnapshot([], 20));

  assert.deepEqual(chessState.operations, ["reset", "observe"]);
});

test("resets the injectable chess state on stop and restart", () => {
  const board = boardNode();
  const root = mutableRoot(board);
  const order: string[] = [];
  const adapterA = new FakeAdapter({ name: "A", order, snapshot: chessSnapshot([], 10) });
  const adapterB = new FakeAdapter({ name: "B", order, snapshot: chessSnapshot([], 20) });
  const chessState = new SpyChessGameState();
  const harness = lifecycleHarness(root, [adapterA, adapterB], {
    chessGameStateFactory: () => chessState,
  });

  harness.lifecycle.start();
  const resetsAfterStart = chessState.resetCalls;
  assert.equal(harness.lifecycle.stop(), true);
  assert.equal(chessState.resetCalls, resetsAfterStart + 1);
  assert.equal(harness.lifecycle.start(), true);
  assert.equal(chessState.resetCalls, resetsAfterStart + 2);
  assert.equal(chessState.observeCalls.length, 2);
});

test("removing and reinserting the same board node resets the chess history", () => {
  const board = boardNode();
  const root = mutableRoot(board);
  const order: string[] = [];
  const adapterA = new FakeAdapter({ name: "A", order, snapshot: chessSnapshot([], 10) });
  const adapterB = new FakeAdapter({ name: "B", order, snapshot: chessSnapshot([], 30) });
  const harness = lifecycleHarness(root, [adapterA, adapterB]);

  harness.lifecycle.start();
  adapterA.handlers?.onSnapshot?.(chessSnapshot(["e4"], 20));
  root.board = null;
  harness.observer.dirty();
  harness.runtime.flush();
  root.board = board;
  harness.observer.dirty();
  harness.runtime.flush();

  assert.equal(
    harness.logger.infoMessages.filter((message) => message.startsWith("Chess state initialized")).length,
    2,
  );
  const summaries = harness.logger.debugMessages.filter((message) => (
    message.startsWith("Chess state\n")
  ));
  assert.match(summaries.at(-1) ?? "", /historyLength: 0/);
});

test("warns on DOM turn mismatch without rewriting or desynchronizing chess.js", () => {
  const root = mutableRoot(boardNode());
  const order: string[] = [];
  const initial = chessSnapshot([], 10);
  const adapter = new FakeAdapter({
    name: "A",
    order,
    snapshot: initial,
    stateProvider: (timestamp) => {
      const state = onlineState(initial);
      return {
        ...state,
        clocks: {
          ...state.clocks,
          activeColor: "white",
          timestamp: timestamp ?? -1,
        },
      };
    },
  });
  const harness = lifecycleHarness(root, [adapter]);
  harness.lifecycle.start();

  adapter.handlers?.onSnapshot?.(chessSnapshot(["e4"], 20));
  adapter.handlers?.onSnapshot?.(chessSnapshot(["e4", "e5"], 30));

  assert.ok(harness.logger.warnMessages.includes([
    "Chess turn mismatch",
    "chessTurn: black",
    "domTurn: white",
    "action: warning-only",
  ].join("\n")));
  assert.equal(
    harness.logger.infoMessages.filter((message) => message.startsWith("Chess move committed")).length,
    2,
  );
  assert.equal(
    harness.logger.warnMessages.some((message) => message.startsWith("Chess state desynchronized")),
    false,
  );
});

test("reconstructs a directly opened midgame from the proven move list and resumes live tracking", () => {
  const midgameMoves = [...REAL_MOVE_HISTORY_SAN];
  const initial = chessSnapshot(midgameMoves, 50);
  const next = chessSnapshot([...midgameMoves, "Qxd4"], 60);
  const board = mutableChessBoard(initial);
  const root = onlineRootForRealAdapter(board.element);
  const lifecycleRuntime = new LifecycleManualRuntime();
  const lifecycleObserver = rootObserverHarness();
  const boardRuntime = new BoardManualRuntime();
  const logger = new LifecycleLogger();
  const chessState = new SpyChessGameState();
  let chessStateFactoryCalls = 0;
  const adapterObserver = {
    boardDirty: null as (() => void) | null,
    historyDirty: null as (() => void) | null,
  };
  const adapterObserverFactory: MutationObserverFactory = (onDirty) => ({
    observe(target: Node): void {
      if (target === root) adapterObserver.historyDirty = onDirty;
      else adapterObserver.boardDirty = onDirty;
    },
    disconnect(): void {},
  });
  const lifecycle = new ChessComOnlineLifecycle({
    root,
    observerFactory: lifecycleObserver.factory,
    runtime: lifecycleRuntime,
    logger,
    urlProvider: () => "https://www.chess.com/game/live/173460826098",
    chessGameStateFactory: () => {
      chessStateFactoryCalls++;
      return chessState;
    },
    adapterFactory: () => new ChessComOnlineAdapter({
      root,
      observerFactory: adapterObserverFactory,
      runtime: boardRuntime,
      logger,
    }),
  });

  assert.equal(lifecycle.start(), true);
  const stateAfterReconstruction = chessState.getState();

  assert.equal(chessStateFactoryCalls, 1);
  assert.equal(stateAfterReconstruction.status, "tracking");
  if (stateAfterReconstruction.status !== "tracking") return;
  assert.equal(stateAfterReconstruction.historyLength, 8);
  assert.equal(stateAfterReconstruction.lastMove?.san, "exd4");
  assert.ok(logger.infoMessages.some((message) => (
    message.startsWith("Chess reconstruction succeeded")
    && message.includes("historyLength: 8")
  )));

  board.setSnapshot(next);
  const boardDirty = adapterObserver.boardDirty;
  if (boardDirty === null) throw new Error("board observer missing");
  boardDirty();
  boardRuntime.flush();

  const resumed = chessState.getState();
  assert.equal(resumed.status, "tracking");
  if (resumed.status !== "tracking") return;
  assert.equal(resumed.historyLength, 9);
  assert.equal(resumed.lastMove?.san, "Qxd4");
});

test("late hydration waits for a complete move list before reconstructing a midgame board", () => {
  const root = mutableRoot(boardNode());
  const order: string[] = [];
  const initial = chessSnapshot([], 10);
  const midgameMoves = [...REAL_MOVE_HISTORY_SAN];
  const midgame = chessSnapshot(midgameMoves, 40);
  let historyPhase: "hydrating" | "ready" = "hydrating";
  const adapter = new FakeAdapter({
    name: "A",
    order,
    snapshot: initial,
    historyProvider: (timestamp) => historyPhase === "ready"
      ? {
          status: "history-ready",
          completeFromStart: true,
          reason: null,
          source: "chesscom-dom-move-list",
          timestamp: timestamp ?? -1,
          plies: midgameMoves.map((notation, index) => ({
            plyIndex: index + 1,
            moveNumber: Math.floor(index / 2) + 1,
            color: index % 2 === 0 ? "white" : "black",
            notation,
          })),
        }
      : {
          status: "history-hydrating",
          completeFromStart: false,
          reason: "history-hydrating",
          source: "chesscom-dom-move-list",
          timestamp: timestamp ?? -1,
          plies: [],
        },
  });
  const harness = lifecycleHarness(root, [adapter], {
    urlProvider: () => "https://www.chess.com/game/live/173460826098",
  });

  harness.lifecycle.start();
  adapter.handlers?.onResync?.(midgame);
  adapter.handlers?.onSnapshot?.(midgame);
  assert.equal(adapter.refreshMoveHistoryCalls.length > 0, true);
  assert.equal(
    harness.logger.infoMessages.some((message) => (
      message.startsWith("Chess reconstruction succeeded")
    )),
    false,
  );

  historyPhase = "ready";
  adapter.refreshMoveHistory();

  assert.ok(harness.logger.warnMessages.some((message) => (
    message.startsWith("Chess reconstruction required")
  )));
  assert.ok(harness.logger.infoMessages.some((message) => (
    message.startsWith("Chess reconstruction succeeded")
    && message.includes("historyLength: 8")
  )));
});

test("resets a concrete game id even when the diagnostic clock fails", () => {
  const root = mutableRoot(boardNode());
  const order: string[] = [];
  const adapter = new FakeAdapter({ name: "A", order, snapshot: chessSnapshot([], 10) });
  let url = "https://www.chess.com/game/live/111";
  let nowCalls = 0;
  const harness = lifecycleHarness(root, [adapter], {
    urlProvider: () => url,
    now: () => {
      nowCalls++;
      if (nowCalls === 4) throw new Error("diagnostic clock boom");
      return nowCalls * 10;
    },
  });

  harness.lifecycle.start();
  adapter.handlers?.onSnapshot?.(chessSnapshot(["e4"], 20));
  url = "https://www.chess.com/game/live/222";
  adapter.handlers?.onSnapshot?.(chessSnapshot([], 30));

  assert.ok(harness.logger.errorMessages.includes(
    "Game context diagnostics failed: diagnostic clock boom",
  ));
  assert.equal(
    harness.logger.infoMessages.filter((message) => message.startsWith("Chess state initialized")).length,
    2,
  );
  assert.equal(
    harness.logger.warnMessages.some((message) => message.startsWith("Chess state desynchronized")),
    false,
  );
});
