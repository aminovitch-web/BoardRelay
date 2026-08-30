import type { WorkerTransport } from "./engineTypes.js";
export declare const STOCKFISH_WORKER_PATH = "engine/stockfish-worker-host.js";
export declare const STOCKFISH_CORE_PATH = "engine/stockfish-18-lite-single.js";
export declare const STOCKFISH_WASM_PATH = "engine/stockfish-18-lite-single.wasm";
export declare function resolveStockfishWorkerUrl(): string;
export declare function createStockfishWorkerTransport(): WorkerTransport;
