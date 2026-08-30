import type { WorkerTransport } from "./engineTypes.js";

interface ExtensionRuntimeApi {
  readonly runtime?: {
    getURL(path: string): string;
  };
}

export const STOCKFISH_WORKER_PATH = "engine/stockfish-worker-host.js";
export const STOCKFISH_CORE_PATH = "engine/stockfish-18-lite-single.js";
export const STOCKFISH_WASM_PATH = "engine/stockfish-18-lite-single.wasm";

function createWorkerBootstrapUrl(workerScriptUrl: string, wasmUrl: string): string {
  return `${workerScriptUrl}#${encodeURIComponent(wasmUrl)}`;
}

function runtimeApi(): ExtensionRuntimeApi | null {
  const runtimeGlobal = globalThis as typeof globalThis & {
    browser?: ExtensionRuntimeApi;
    chrome?: ExtensionRuntimeApi;
  };
  if (runtimeGlobal.browser !== undefined) {
    return runtimeGlobal.browser;
  }
  if (runtimeGlobal.chrome !== undefined) {
    return runtimeGlobal.chrome;
  }
  return null;
}

export function resolveStockfishWorkerUrl(): string {
  const api = runtimeApi();
  const getURL = api?.runtime?.getURL;
  if (typeof getURL !== "function") {
    throw new Error("Extension runtime getURL() is unavailable");
  }
  return createWorkerBootstrapUrl(
    getURL(STOCKFISH_WORKER_PATH),
    getURL(STOCKFISH_WASM_PATH),
  );
}

export function createStockfishWorkerTransport(): WorkerTransport {
  if (typeof Worker === "undefined") {
    throw new Error("Web Worker is unavailable in this runtime");
  }

  const url = resolveStockfishWorkerUrl();
  let worker: Worker;
  try {
    worker = new Worker(url);
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause);
    throw new Error(`Failed to instantiate Stockfish worker at '${url}': ${message}`);
  }

  const transport: WorkerTransport = {
    postMessage(message: string): void {
      worker.postMessage(message);
    },
    onmessage: null,
    onerror: null,
    terminate(): void {
      worker.terminate();
    },
  };

  worker.onmessage = (event: MessageEvent<unknown>) => {
    const data = event.data;
    if (typeof data === "object" && data !== null) {
      const payload = data as Record<string, unknown>;
      if (payload["type"] === "boardrelay-worker-status") {
        console.log(`[BoardRelay Engine Host] Status (${String(payload["phase"])}):`, data);
        return;
      }
      if (payload["type"] === "boardrelay-worker-fetch") {
        console.log(`[BoardRelay Engine Host] Fetch (${String(payload["phase"])}):`, data);
        return;
      }
      if (payload["type"] === "boardrelay-worker-error") {
        const message = String(payload["message"] || "Stockfish worker internal error");
        const phase = String(payload["phase"] || "unknown-phase");
        const error = new Error(`[${phase}] ${message}`);
        if (typeof payload["stack"] === "string") {
          error.stack = payload["stack"];
        }
        console.error(`[BoardRelay Engine Host Error]`, error);
        transport.onerror?.(error);
        return;
      }
    }
    transport.onmessage?.(String(event.data ?? ""));
  };

  worker.onerror = (event: Event | ErrorEvent) => {
    let message = `Stockfish worker runtime error for '${url}'`;
    if (event instanceof ErrorEvent) {
      if (event.error instanceof Error && event.error.message) {
        message = `${message}: ${event.error.message}`;
      } else if (event.message) {
        message = `${message}: ${event.message}`;
      } else if (event.filename) {
        message = `${message}: at ${event.filename}:${event.lineno}:${event.colno}`;
      }
    }
    const error = event instanceof ErrorEvent && event.error instanceof Error
      ? event.error
      : new Error(message);
    transport.onerror?.(error);
  };

  worker.onmessageerror = () => {
    transport.onerror?.(new Error(`Stockfish worker message deserialization error for '${url}'`));
  };

  return transport;
}
