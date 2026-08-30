import type { EngineAnalysisResult, EngineStatus } from "./engineTypes.js";
export declare const ENGINE_HOST_PORT_NAME = "boardrelay-engine";
export type EngineHostCommand = {
    readonly kind: "start";
} | {
    readonly kind: "analyze";
    readonly fen: string;
} | {
    readonly kind: "stop";
} | {
    readonly kind: "dispose";
};
export type EngineHostEvent = {
    readonly kind: "status";
    readonly status: EngineStatus;
} | {
    readonly kind: "result";
    readonly result: EngineAnalysisResult;
} | {
    readonly kind: "error";
    readonly message: string;
    readonly stack: string | null;
};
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
        connect?(options: {
            name?: string;
        }): RuntimePort;
        onConnect?: {
            addListener(listener: (port: RuntimePort) => void): void;
            removeListener?(listener: (port: RuntimePort) => void): void;
        };
        getURL?(path: string): string;
    };
}
export declare function resolveEngineHostRuntimeApi(): EngineHostRuntimeApi | null;
export declare function isEngineHostCommand(message: unknown): message is EngineHostCommand;
export declare function asEngineHostErrorEvent(error: unknown): EngineHostEvent;
