import assert from "node:assert/strict";
import test from "node:test";

import {
  STOCKFISH_CORE_PATH,
  STOCKFISH_WORKER_PATH,
  STOCKFISH_WASM_PATH,
  resolveStockfishWorkerUrl,
  createStockfishWorkerTransport,
} from "../src/engine/stockfishWorkerTransport.js";

test("stockfish worker path constants are configured correctly", () => {
  assert.equal(STOCKFISH_WORKER_PATH, "engine/stockfish-worker-host.js");
  assert.equal(STOCKFISH_CORE_PATH, "engine/stockfish-18-lite-single.js");
  assert.equal(STOCKFISH_WASM_PATH, "engine/stockfish-18-lite-single.wasm");
});

test("resolveStockfishWorkerUrl uses browser.runtime.getURL when available", () => {
  const originalBrowser = (globalThis as Record<string, unknown>).browser;
  try {
    (globalThis as Record<string, unknown>).browser = {
      runtime: {
        getURL(path: string): string {
          return `moz-extension://test-uuid/${path}`;
        },
      },
    };

    const url = resolveStockfishWorkerUrl();
    assert.equal(
      url,
      "moz-extension://test-uuid/engine/stockfish-worker-host.js#"
        + encodeURIComponent("moz-extension://test-uuid/engine/stockfish-18-lite-single.wasm"),
    );
  } finally {
    (globalThis as Record<string, unknown>).browser = originalBrowser;
  }
});

test("resolveStockfishWorkerUrl uses chrome.runtime.getURL as fallback", () => {
  const originalBrowser = (globalThis as Record<string, unknown>).browser;
  const originalChrome = (globalThis as Record<string, unknown>).chrome;
  try {
    delete (globalThis as Record<string, unknown>).browser;
    (globalThis as Record<string, unknown>).chrome = {
      runtime: {
        getURL(path: string): string {
          return `chrome-extension://test-uuid/${path}`;
        },
      },
    };

    const url = resolveStockfishWorkerUrl();
    assert.equal(
      url,
      "chrome-extension://test-uuid/engine/stockfish-worker-host.js#"
        + encodeURIComponent("chrome-extension://test-uuid/engine/stockfish-18-lite-single.wasm"),
    );
  } finally {
    (globalThis as Record<string, unknown>).browser = originalBrowser;
    (globalThis as Record<string, unknown>).chrome = originalChrome;
  }
});

test("resolveStockfishWorkerUrl throws when runtime API is unavailable", () => {
  const originalBrowser = (globalThis as Record<string, unknown>).browser;
  const originalChrome = (globalThis as Record<string, unknown>).chrome;
  try {
    delete (globalThis as Record<string, unknown>).browser;
    delete (globalThis as Record<string, unknown>).chrome;

    assert.throws(
      () => resolveStockfishWorkerUrl(),
      /Extension runtime getURL\(\) is unavailable/,
    );
  } finally {
    (globalThis as Record<string, unknown>).browser = originalBrowser;
    (globalThis as Record<string, unknown>).chrome = originalChrome;
  }
});

test("createStockfishWorkerTransport creates transport and forwards worker events and errors", () => {
  const originalBrowser = (globalThis as Record<string, unknown>).browser;
  const originalWorker = (globalThis as Record<string, unknown>).Worker;
  try {
    (globalThis as Record<string, unknown>).browser = {
      runtime: {
        getURL(path: string): string {
          return `moz-extension://test-uuid/${path}`;
        },
      },
    };

    class FakeDomWorker {
      static lastInstance: FakeDomWorker | null = null;
      url: string;
      sent: unknown[] = [];
      terminated = false;
      onmessage: ((e: MessageEvent) => void) | null = null;
      onerror: ((e: Event | ErrorEvent) => void) | null = null;
      onmessageerror: ((e: MessageEvent) => void) | null = null;

      constructor(url: string) {
        this.url = url;
        FakeDomWorker.lastInstance = this;
      }
      postMessage(msg: unknown): void {
        this.sent.push(msg);
      }
      terminate(): void {
        this.terminated = true;
      }
    }

    (globalThis as Record<string, unknown>).Worker = FakeDomWorker;

    const transport = createStockfishWorkerTransport();
    const messages: string[] = [];
    const errors: unknown[] = [];
    transport.onmessage = (msg) => messages.push(msg);
    transport.onerror = (err) => errors.push(err);

    const worker = FakeDomWorker.lastInstance;
    assert.ok(worker);
    assert.equal(
      worker.url,
      "moz-extension://test-uuid/engine/stockfish-worker-host.js#"
        + encodeURIComponent("moz-extension://test-uuid/engine/stockfish-18-lite-single.wasm"),
    );

    transport.postMessage("uci");
    assert.deepEqual(worker.sent, ["uci"]);

    worker.onmessage?.({
      data: { type: "boardrelay-worker-status", phase: "worker-bootstrapped" },
    } as MessageEvent);
    worker.onmessage?.({
      data: "uciok",
    } as MessageEvent);
    worker.onmessage?.({
      data: {
        type: "boardrelay-worker-error",
        phase: "instantiate-wasm",
        message: "compile failed",
        stack: "stack",
      },
    } as MessageEvent);

    assert.deepEqual(messages, ["uciok"]);
    assert.equal(errors.length, 1);
    assert.match(String(errors[0]), /instantiate-wasm/);
    assert.match(String(errors[0]), /compile failed/);

    transport.terminate();
    assert.equal(worker.terminated, true);
  } finally {
    (globalThis as Record<string, unknown>).browser = originalBrowser;
    (globalThis as Record<string, unknown>).Worker = originalWorker;
  }
});
