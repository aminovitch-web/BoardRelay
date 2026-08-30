import { type EngineAnalysisConfig, type EngineAnalysisResult, type EngineControllerPort, type EngineStatus, type WorkerTransportFactory } from "./engineTypes.js";
export type EngineResultCallback = (result: EngineAnalysisResult) => void;
export type EngineErrorCallback = (err: unknown) => void;
export interface StockfishControllerOptions {
    readonly workerFactory: WorkerTransportFactory;
    readonly config?: EngineAnalysisConfig;
    readonly onResult?: EngineResultCallback;
    readonly onError?: EngineErrorCallback;
    readonly onStatusChange?: (status: EngineStatus) => void;
}
export declare class StockfishController implements EngineControllerPort {
    private status;
    private worker;
    private currentAnalysis;
    private queuedAnalysis;
    private staleBestmoveRestartPending;
    private readonly config;
    private readonly onResult;
    private readonly onError;
    private readonly onStatusChange;
    private readonly workerFactory;
    constructor(options: StockfishControllerOptions);
    getStatus(): EngineStatus;
    start(): void;
    analyze(fen: string): void;
    stop(): void;
    dispose(): void;
    private handleWorkerMessage;
    private handleInfoLine;
    private handleBestmove;
    private handleWorkerError;
    private beginAnalysis;
    private dispatchAnalysisCommands;
    private dispatchQueuedAnalysisIfReady;
    private replaceQueuedAnalysis;
    private emitInvalidated;
    private clearAnalysisState;
    private send;
    private safeTerminateWorker;
    private setStatus;
    private debugCommand;
    private debugUci;
    private debugError;
}
