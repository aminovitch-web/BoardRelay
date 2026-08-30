import assert from "node:assert/strict";
import test from "node:test";

import {
  startBoardRelayContentScript,
  stopBoardRelayContentScript,
  type ContentLifecycleController,
  type ContentLifecycleFactory,
} from "../src/extension/contentBootstrap.js";
import { ChessComOnlineLifecycle } from "../src/extension/ChessComOnlineLifecycle.js";
import type { Logger } from "../src/diagnostics/logger.js";
import type { OnlineAdapterPort } from "../src/extension/ChessComOnlineLifecycle.js";

function fakeDocumentRoot(): ParentNode & Node {
  return {} as ParentNode & Node;
}

test("starts only one lifecycle controller per document root", () => {
  const root = fakeDocumentRoot();
  let constructions = 0;
  let starts = 0;
  let stops = 0;
  const factory: ContentLifecycleFactory = () => {
    constructions++;
    return {
      start(): boolean { starts++; return true; },
      stop(): boolean { stops++; return true; },
    } satisfies ContentLifecycleController;
  };

  const first = startBoardRelayContentScript(root, factory);
  const second = startBoardRelayContentScript(root, factory);

  assert.equal(first, second);
  assert.equal(constructions, 1);
  assert.equal(starts, 1);
  assert.equal(stopBoardRelayContentScript(root), true);
  assert.equal(stopBoardRelayContentScript(root), false);
  assert.equal(stops, 1);
});

test("does not retain a lifecycle that failed to start", () => {
  const root = fakeDocumentRoot();
  let constructions = 0;
  const failingFactory: ContentLifecycleFactory = () => {
    constructions++;
    return {
      start: () => false,
      stop: () => true,
    };
  };

  assert.throws(
    () => startBoardRelayContentScript(root, failingFactory),
    /BoardRelay content lifecycle failed to start/,
  );
  assert.throws(
    () => startBoardRelayContentScript(root, failingFactory),
    /BoardRelay content lifecycle failed to start/,
  );
  assert.equal(constructions, 2);
});

test("retains a failed lifecycle only until startup cleanup can be retried", () => {
  const root = fakeDocumentRoot();
  let stops = 0;
  const factory: ContentLifecycleFactory = () => ({
    start: () => false,
    stop: () => ++stops >= 2,
  });

  assert.throws(
    () => startBoardRelayContentScript(root, factory),
    /BoardRelay content lifecycle failed to start/,
  );
  assert.equal(stops, 1);
  assert.equal(stopBoardRelayContentScript(root), true);
  assert.equal(stops, 2);
  assert.equal(stopBoardRelayContentScript(root), false);
});

test("retains the real lifecycle until its active adapter is cleaned up", () => {
  const board = {} as Element;
  const root = {
    querySelector(): Element | null { return board; },
  } as unknown as ParentNode & Node;
  const logger: Logger = {
    debug: () => undefined,
    info: () => undefined,
    warn: () => undefined,
    error: () => undefined,
  };
  let disconnectFails = true;
  let adapterActive = false;
  let constructions = 0;
  const adapter: OnlineAdapterPort = {
    connect(): boolean { adapterActive = true; return true; },
    disconnect(): void {
      if (disconnectFails) throw new Error("disconnect boom");
      adapterActive = false;
    },
    refreshMoveHistory(): void {},
    readState(): never { throw new Error("state should not be read"); },
  };
  const factory: ContentLifecycleFactory = (receivedRoot) => {
    constructions++;
    return new ChessComOnlineLifecycle({
      root: receivedRoot,
      adapterFactory: () => adapter,
      observerFactory: () => ({ observe: () => undefined, disconnect: () => undefined }),
      logger,
    });
  };

  const first = startBoardRelayContentScript(root, factory);
  assert.equal(adapterActive, true);
  assert.equal(stopBoardRelayContentScript(root), false);
  assert.equal(startBoardRelayContentScript(root, factory), first);
  assert.equal(constructions, 1);
  assert.equal(adapterActive, true);

  disconnectFails = false;
  assert.equal(stopBoardRelayContentScript(root), true);
  assert.equal(adapterActive, false);
});
