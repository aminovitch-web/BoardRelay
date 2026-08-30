import assert from "node:assert/strict";
import test from "node:test";

import {
  ChessComOnlineAdapter,
} from "../src/chesscom/ChessComOnlineAdapter.js";
import type { MoveHistoryObserverSnapshot } from "../src/chesscom/moveHistoryReader.js";
import type {
  MoveObserverRuntime,
  MutationObserverFactory,
} from "../src/chesscom/moveObserver.js";
import { CLASS_NAMES, SELECTORS } from "../src/chesscom/selectors.js";
import type { Logger } from "../src/diagnostics/logger.js";
import type { BoardSnapshot, LogicalMoveEvent } from "../src/game/types.js";
import { fakeElement, fakeRoot } from "./domFakes.js";
import { realMoveHistoryRoot } from "./moveHistoryFixture.js";

class AdapterRuntime implements MoveObserverRuntime {
  private job: (() => void) | null = null;
  nowValue = 1;
  now(): number { return this.nowValue++; }
  schedule(callback: () => void, _delayMs: number): unknown { this.job = callback; return 1; }
  cancel(_handle: unknown): void { this.job = null; }
  flush(): void { const job = this.job; this.job = null; job?.(); }
}

class AdapterLogger implements Logger {
  readonly warnings: string[] = [];
  debug(_message: string): void {}
  info(_message: string): void {}
  warn(message: string): void { this.warnings.push(message); }
  error(_message: string): void {}
}

function dynamicBoard(initialClasses: readonly (readonly string[])[]): {
  readonly element: Element;
  setPieces(classes: readonly (readonly string[])[]): void;
} {
  let pieces = initialClasses.map((classes) => fakeElement({ classes }));
  return {
    element: {
      querySelectorAll(selector: string): NodeListOf<Element> {
        assert.equal(selector, SELECTORS.PIECE);
        return pieces as unknown as NodeListOf<Element>;
      },
    } as unknown as Element,
    setPieces(classes): void {
      pieces = classes.map((tokens) => fakeElement({ classes: tokens }));
    },
  };
}

function rootWithBoard(board: Element): ParentNode {
  const historyRoot = realMoveHistoryRoot();
  const layout = fakeElement({ query: { [SELECTORS.BOARD]: board } });
  return fakeRoot({
    query: {
      [SELECTORS.BOARD_LAYOUT]: layout,
      [SELECTORS.BOARD]: board,
      [SELECTORS.ACTIVE_CLOCK]: null,
      [SELECTORS.MOVE_HISTORY_WRAPPER]: historyRoot.querySelector(SELECTORS.MOVE_HISTORY_WRAPPER),
    },
    queryAll: {
      [SELECTORS.CLOCK]: [],
      [SELECTORS.CAPTURED]: [],
    },
  });
}

function playerNode(username: string): Element {
  return fakeElement({
    query: {
      [SELECTORS.PLAYER_USERNAME]: fakeElement({
        textContent: username,
      }),
      [SELECTORS.PLAYER_RATING]: null,
    },
  });
}

function playerClock(position: "top" | "bottom", color: "white" | "black"): Element {
  return fakeElement({
    classes: [
      "clock-component",
      position === "top" ? CLASS_NAMES.CLOCK_TOP : CLASS_NAMES.CLOCK_BOTTOM,
      color === "white" ? CLASS_NAMES.CLOCK_WHITE : CLASS_NAMES.CLOCK_BLACK,
    ],
    query: { [SELECTORS.CLOCK_TIME]: null },
  });
}

function mutablePlayerRoot(board: Element): {
  readonly root: ParentNode;
  setGame(options: {
    readonly localPosition: "top" | "bottom";
    readonly localColor: "white" | "black";
  }): void;
} {
  const layout = fakeElement({ query: { [SELECTORS.BOARD]: board } });
  const authenticated = fakeElement({
    textContent: "Dalkoniow",
    attributes: { href: "/member/dalkoniow" },
  });
  let top = playerNode("varaa2");
  let bottom = playerNode("Dalkoniow");
  let clocks = [playerClock("top", "black"), playerClock("bottom", "white")];
  return {
    root: {
      querySelector(selector: string): Element | null {
        if (selector === SELECTORS.BOARD_LAYOUT) return layout;
        if (selector === SELECTORS.BOARD) return board;
        if (selector === SELECTORS.PLAYER_TOP) return top;
        if (selector === SELECTORS.PLAYER_BOTTOM) return bottom;
        return null;
      },
      querySelectorAll(selector: string): NodeListOf<Element> {
        const elements = selector === SELECTORS.CLOCK
          ? clocks
          : selector === SELECTORS.AUTHENTICATED_MEMBER_LINK
            ? [authenticated]
            : [];
        return elements as unknown as NodeListOf<Element>;
      },
    } as unknown as ParentNode,
    setGame({ localPosition, localColor }): void {
      const opponentColor = localColor === "white" ? "black" : "white";
      top = playerNode(
        localPosition === "top" ? "Dalkoniow" : "varaa2",
      );
      bottom = playerNode(
        localPosition === "bottom" ? "Dalkoniow" : "varaa2",
      );
      clocks = [
        playerClock("top", localPosition === "top" ? localColor : opponentColor),
        playerClock("bottom", localPosition === "bottom" ? localColor : opponentColor),
      ];
    },
  };
}

function adapterHarness(root: ParentNode): {
  readonly adapter: ChessComOnlineAdapter;
  readonly runtime: AdapterRuntime;
  readonly logger: AdapterLogger;
  dirty(): void;
  readonly disconnected: boolean;
} {
  let onDirty: (() => void) | null = null;
  let disconnected = false;
  const observerFactory: MutationObserverFactory = (callback) => {
    onDirty = callback;
    return {
      observe(): void {},
      disconnect(): void { disconnected = true; },
    };
  };
  const runtime = new AdapterRuntime();
  const logger = new AdapterLogger();
  return {
    adapter: new ChessComOnlineAdapter({ root, observerFactory, runtime, logger }),
    runtime,
    logger,
    dirty(): void {
      if (onDirty === null) throw new Error("adapter not connected");
      onDirty();
    },
    get disconnected(): boolean { return disconnected; },
  };
}

test("reports a missing Online board without starting observation", () => {
  const root = fakeRoot({ query: {}, queryAll: {} });
  const harness = adapterHarness(root);

  assert.equal(harness.adapter.detectBoard(), null);
  assert.deepEqual(harness.adapter.readBoard(5), { kind: "not-ready", reason: "board-not-found" });
  assert.equal(harness.adapter.connect({ onMove: () => undefined }), false);
  assert.deepEqual(harness.logger.warnings, ["Chess.com Online board not found"]);
});

test("detects the board inside the confirmed layout and reads a normalized state", () => {
  const board = dynamicBoard([
    ["piece", "wp", "square-42"],
    ["piece", "bk", "square-58"],
  ]);
  const harness = adapterHarness(rootWithBoard(board.element));

  assert.equal(harness.adapter.detectBoard(), board.element);
  assert.deepEqual(harness.adapter.readState(77), {
    board: {
      kind: "success",
      snapshot: {
        pieces: [
          { color: "white", type: "pawn", square: "d2" },
          { color: "black", type: "king", square: "e8" },
        ],
        timestamp: 77,
      },
    },
    clocks: { white: null, black: null, activeColor: null, timestamp: 77 },
    capturedPieces: { groups: [], timestamp: 77 },
    players: {
      authenticated: {
        kind: "unavailable",
        reason: "authenticated-member-link-not-found",
      },
      local: { username: null, position: null, color: null, rating: null },
      opponent: { username: null, position: null, color: null, rating: null },
      unavailableReason: "authenticated-member-link-not-found",
      mismatches: [],
      timestamp: 77,
    },
  });
});

test("readState refreshes authenticated player identity and color without caching", () => {
  const board = dynamicBoard([
    ["piece", "wk", "square-51"],
    ["piece", "bk", "square-58"],
  ]);
  const dynamicRoot = mutablePlayerRoot(board.element);
  const harness = adapterHarness(dynamicRoot.root);

  const first = harness.adapter.readState(80);
  dynamicRoot.setGame({ localPosition: "top", localColor: "black" });
  const second = harness.adapter.readState(81);

  assert.deepEqual(first.players.local, {
    username: "Dalkoniow",
    position: "bottom",
    color: "white",
    rating: null,
  });
  assert.equal(first.players.timestamp, 80);
  assert.deepEqual(second.players.local, {
    username: "Dalkoniow",
    position: "top",
    color: "black",
    rating: null,
  });
  assert.deepEqual(second.players.opponent, {
    username: "varaa2",
    position: "bottom",
    color: "white",
    rating: null,
  });
  assert.equal(second.players.timestamp, 81);
});

test("connect delegates stable logical events and disconnect stops the observer", () => {
  const board = dynamicBoard([["piece", "wp", "square-42"]]);
  const harness = adapterHarness(rootWithBoard(board.element));
  const events: LogicalMoveEvent[] = [];

  assert.equal(harness.adapter.connect({ onMove: (event) => events.push(event) }), true);
  board.setPieces([["piece", "wp", "square-44"]]);
  harness.dirty();
  harness.runtime.flush();

  assert.deepEqual(events, [{ kind: "move", color: "white", piece: "pawn", from: "d2", to: "d4" }]);
  harness.adapter.disconnect();
  assert.equal(harness.disconnected, true);
});

test("connect forwards stable snapshot synchronization diagnostics", () => {
  const board = dynamicBoard([["piece", "wp", "square-42"]]);
  const harness = adapterHarness(rootWithBoard(board.element));
  const snapshots: BoardSnapshot[] = [];

  assert.equal(harness.adapter.connect({
    onMove: () => undefined,
    onSnapshot: (snapshot) => snapshots.push(snapshot),
  }), true);

  assert.equal(snapshots.length, 1);
  assert.deepEqual(snapshots[0]?.pieces, [
    { color: "white", type: "pawn", square: "d2" },
  ]);
});

test("connect forwards an initial normalized move history snapshot", () => {
  const board = dynamicBoard([["piece", "wp", "square-42"]]);
  const harness = adapterHarness(rootWithBoard(board.element));
  const histories: MoveHistoryObserverSnapshot[] = [];

  assert.equal(harness.adapter.connect({
    onMove: () => undefined,
    onMoveHistory: (snapshot) => histories.push(snapshot),
  }), true);

  assert.equal(histories.length, 1);
  assert.equal(histories[0]?.status, "history-ready");
  assert.deepEqual(histories[0]?.plies.map((ply) => ply.notation), [
    "d4", "d5", "e4", "dxe4", "b4", "e5", "Nc3", "exd4",
  ]);
});

test("rolls back a failed observer start so connect can be retried", () => {
  const board = dynamicBoard([["piece", "wp", "square-42"]]);
  const runtime = new AdapterRuntime();
  const logger = new AdapterLogger();
  let factoryCalls = 0;
  let failedObserverDisconnected = false;
  const observerFactory: MutationObserverFactory = () => {
    factoryCalls++;
    if (factoryCalls === 1) {
      return {
        observe(): void { throw new Error("observe boom"); },
        disconnect(): void { failedObserverDisconnected = true; },
      };
    }
    return {
      observe(): void {},
      disconnect(): void {},
    };
  };
  const adapter = new ChessComOnlineAdapter({
    root: rootWithBoard(board.element),
    observerFactory,
    runtime,
    logger,
  });

  assert.throws(
    () => adapter.connect({ onMove: () => undefined }),
    /observe boom/,
  );
  assert.equal(failedObserverDisconnected, true);
  assert.equal(adapter.connect({ onMove: () => undefined }), true);
});

test("retains a failed observer until rollback cleanup can be retried", () => {
  const board = dynamicBoard([["piece", "wp", "square-42"]]);
  const runtime = new AdapterRuntime();
  const logger = new AdapterLogger();
  let factoryCalls = 0;
  let disconnectCalls = 0;
  const observerFactory: MutationObserverFactory = () => {
    factoryCalls++;
    if (factoryCalls === 1) {
      return {
        observe(): void { throw new Error("observe boom"); },
        disconnect(): void {
          disconnectCalls++;
          if (disconnectCalls === 1) throw new Error("cleanup boom");
        },
      };
    }
    return {
      observe(): void {},
      disconnect(): void {},
    };
  };
  const adapter = new ChessComOnlineAdapter({
    root: rootWithBoard(board.element),
    observerFactory,
    runtime,
    logger,
  });

  assert.throws(
    () => adapter.connect({ onMove: () => undefined }),
    /observe boom/,
  );
  assert.equal(adapter.connect({ onMove: () => undefined }), false);
  assert.equal(factoryCalls, 1);

  adapter.disconnect();
  assert.ok(disconnectCalls >= 2);
  assert.equal(adapter.connect({ onMove: () => undefined }), true);
  assert.equal(factoryCalls, 4);
});
