import type {
  EngineAnalysisResult,
  EngineStatus,
} from "./engineTypes.js";

export const ENGINE_HOST_PORT_NAME = "boardrelay-engine";

export type EngineHostCommand =
  | { readonly kind: "start" }
  | { readonly kind: "analyze"; readonly fen: string }
  | { readonly kind: "stop" }
  | { readonly kind: "dispose" };

export type EngineHostEvent =
  | { readonly kind: "status"; readonly status: EngineStatus }
  | { readonly kind: "result"; readonly result: EngineAnalysisResult }
  | { readonly kind: "error"; readonly message: string; readonly stack: string | null };

export interface RuntimePort {
  readonly name: string;
  postMessage(message: unknown): void;
  disconnect(): void;
  readonly onMessage: {
    addListener(listener: (message: unknown) => void): void;
    removeListener(listener: (message: unknown) => void): void;
  };
  readonly onDisconnect: {
    addListener(listener: () => void): void;
    removeListener(listener: () => void): void;
  };
}

export interface EngineHostRuntimeApi {
  readonly runtime?: {
    connect?(options: { name?: string }): RuntimePort;
    onConnect?: {
      addListener(listener: (port: RuntimePort) => void): void;
      removeListener?(listener: (port: RuntimePort) => void): void;
    };
    getURL?(path: string): string;
  };
}

export function resolveEngineHostRuntimeApi(): EngineHostRuntimeApi | null {
  const runtimeGlobal = globalThis as typeof globalThis & {
    browser?: EngineHostRuntimeApi;
    chrome?: EngineHostRuntimeApi;
  };
  if (runtimeGlobal.browser !== undefined) return runtimeGlobal.browser;
  if (runtimeGlobal.chrome !== undefined) return runtimeGlobal.chrome;
  return null;
}

export function isEngineHostCommand(message: unknown): message is EngineHostCommand {
  if (typeof message !== "object" || message === null) return false;
  const kind = (message as { kind?: unknown }).kind;
  if (kind === "start" || kind === "stop" || kind === "dispose") return true;
  return kind === "analyze" && typeof (message as { fen?: unknown }).fen === "string";
}

export function asEngineHostErrorEvent(error: unknown): EngineHostEvent {
  if (error instanceof Error) {
    return {
      kind: "error",
      message: error.message,
      stack: error.stack ?? null,
    };
  }
  return {
    kind: "error",
    message: String(error),
    stack: null,
  };
}
