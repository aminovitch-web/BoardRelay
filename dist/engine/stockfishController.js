import { DEFAULT_ENGINE_CONFIG, } from "./engineTypes.js";
import { parseUciLine } from "./uciParser.js";
let analysisCounter = 0;
let positionCounter = 0;
function nextAnalysisId() {
    analysisCounter += 1;
    return `analysis-${analysisCounter}`;
}
function nextPositionId() {
    positionCounter += 1;
    return `position-${positionCounter}`;
}
function createAnalysisState(fen) {
    return {
        analysisId: nextAnalysisId(),
        positionId: nextPositionId(),
        fen,
        depth: 0,
        score: null,
        pv: [],
        bestmove: null,
        ponder: null,
    };
}
function buildResult(analysis, status) {
    return {
        analysisId: analysis.analysisId,
        positionId: analysis.positionId,
        fen: analysis.fen,
        status,
        depth: analysis.depth,
        score: analysis.score,
        pv: analysis.pv,
        bestmove: analysis.bestmove,
        ponder: analysis.ponder,
    };
}
export class StockfishController {
    status = "idle";
    worker = null;
    currentAnalysis = null;
    queuedAnalysis = null;
    staleBestmoveRestartPending = false;
    config;
    onResult;
    onError;
    onStatusChange;
    workerFactory;
    constructor(options) {
        this.workerFactory = options.workerFactory;
        this.config = options.config ?? DEFAULT_ENGINE_CONFIG;
        this.onResult = options.onResult ?? (() => undefined);
        this.onError = options.onError ?? (() => undefined);
        this.onStatusChange = options.onStatusChange ?? null;
    }
    getStatus() {
        return this.status;
    }
    start() {
        if (this.status !== "idle"
            && this.status !== "error") {
            return;
        }
        if (this.status === "error") {
            this.safeTerminateWorker();
            this.clearAnalysisState();
        }
        this.setStatus("starting");
        let worker;
        try {
            worker = this.workerFactory();
        }
        catch (error) {
            this.setStatus("error");
            this.onError(error);
            return;
        }
        this.worker = worker;
        worker.onmessage = (line) => {
            this.handleWorkerMessage(line);
        };
        worker.onerror = (error) => {
            this.handleWorkerError(error);
        };
        this.setStatus("waiting-uciok");
        this.send("uci");
    }
    analyze(fen) {
        if (this.status === "disposed" || this.status === "error")
            return;
        const next = createAnalysisState(fen);
        if (this.status === "idle") {
            this.replaceQueuedAnalysis(next);
            this.start();
            return;
        }
        if (this.status === "starting"
            || this.status === "waiting-uciok"
            || this.status === "waiting-readyok") {
            this.replaceQueuedAnalysis(next);
            return;
        }
        if (this.status === "ready") {
            this.queuedAnalysis = null;
            this.beginAnalysis(next);
            return;
        }
        if (this.status === "analyzing") {
            if (this.currentAnalysis !== null) {
                this.emitInvalidated(this.currentAnalysis);
            }
            if (this.queuedAnalysis !== null) {
                this.emitInvalidated(this.queuedAnalysis);
            }
            this.queuedAnalysis = null;
            this.beginAnalysis(next, true);
        }
    }
    stop() {
        if (this.status === "disposed" || this.status === "idle")
            return;
        if (this.currentAnalysis !== null) {
            this.emitInvalidated(this.currentAnalysis);
        }
        if (this.queuedAnalysis !== null) {
            this.emitInvalidated(this.queuedAnalysis);
        }
        this.clearAnalysisState();
        if (this.status === "analyzing") {
            this.send("stop");
        }
        if (this.status !== "starting"
            && this.status !== "waiting-uciok"
            && this.status !== "waiting-readyok"
            && this.status !== "error") {
            this.setStatus("ready");
        }
    }
    dispose() {
        if (this.status === "disposed")
            return;
        if (this.currentAnalysis !== null) {
            this.emitInvalidated(this.currentAnalysis);
        }
        if (this.queuedAnalysis !== null) {
            this.emitInvalidated(this.queuedAnalysis);
        }
        this.clearAnalysisState();
        this.setStatus("disposed");
        this.safeTerminateWorker();
    }
    handleWorkerMessage(raw) {
        if (this.status === "disposed")
            return;
        this.debugUci("raw", raw);
        const parsed = parseUciLine(raw);
        switch (parsed.kind) {
            case "uciok": {
                if (this.status === "waiting-uciok") {
                    this.setStatus("waiting-readyok");
                    this.send("isready");
                }
                return;
            }
            case "readyok": {
                if (this.status === "waiting-readyok") {
                    this.setStatus("ready");
                    this.dispatchQueuedAnalysisIfReady();
                }
                return;
            }
            case "info": {
                this.handleInfoLine(parsed.info);
                return;
            }
            case "bestmove": {
                this.handleBestmove(parsed.bestmove, parsed.ponder);
                return;
            }
            case "unknown":
                return;
        }
    }
    handleInfoLine(info) {
        if (this.status !== "analyzing" || this.currentAnalysis === null)
            return;
        if (this.staleBestmoveRestartPending) {
            this.staleBestmoveRestartPending = false;
        }
        if (info.depth !== undefined) {
            this.currentAnalysis.depth = info.depth;
        }
        if (info.score !== undefined) {
            this.currentAnalysis.score = info.score;
        }
        if (info.pv !== undefined && info.pv.length > 0) {
            this.currentAnalysis.pv = info.pv;
        }
        this.debugUci("info", [
            `analysisId=${this.currentAnalysis.analysisId}`,
            `positionId=${this.currentAnalysis.positionId}`,
            `depth=${info.depth ?? "unavailable"}`,
            `score=${info.score?.type === "cp"
                ? `cp ${info.score.cp ?? "unavailable"}`
                : info.score?.type === "mate"
                    ? `mate ${info.score.mate ?? "unavailable"}`
                    : "unavailable"}`,
            `pv=${info.pv?.join(" ") ?? "unavailable"}`,
        ].join(" "));
        this.onResult(buildResult(this.currentAnalysis, "partial"));
    }
    handleBestmove(bestmove, ponder) {
        if (this.status !== "analyzing" || this.currentAnalysis === null)
            return;
        if (this.staleBestmoveRestartPending) {
            this.staleBestmoveRestartPending = false;
            this.dispatchAnalysisCommands(this.currentAnalysis);
            return;
        }
        this.debugUci("bestmove", [
            `analysisId=${this.currentAnalysis.analysisId}`,
            `positionId=${this.currentAnalysis.positionId}`,
            `bestmove=${bestmove}`,
            `ponder=${ponder ?? "unavailable"}`,
        ].join(" "));
        this.currentAnalysis.bestmove = bestmove;
        this.currentAnalysis.ponder = ponder;
        const completed = this.currentAnalysis;
        this.currentAnalysis = null;
        this.setStatus("ready");
        this.onResult(buildResult(completed, "completed"));
        this.dispatchQueuedAnalysisIfReady();
    }
    handleWorkerError(error) {
        if (this.status === "disposed")
            return;
        this.debugError("worker-error", error);
        if (this.currentAnalysis !== null) {
            this.emitInvalidated(this.currentAnalysis);
        }
        if (this.queuedAnalysis !== null) {
            this.emitInvalidated(this.queuedAnalysis);
        }
        this.clearAnalysisState();
        this.setStatus("error");
        this.onError(error);
    }
    beginAnalysis(analysis, expectStaleBestmove = false) {
        this.currentAnalysis = analysis;
        this.staleBestmoveRestartPending = expectStaleBestmove;
        if (expectStaleBestmove) {
            this.debugCommand("stop", analysis);
            this.send("stop");
        }
        this.dispatchAnalysisCommands(analysis);
        this.setStatus("analyzing");
    }
    dispatchAnalysisCommands(analysis) {
        this.debugCommand(`position fen ${analysis.fen}`, analysis);
        this.send(`position fen ${analysis.fen}`);
        this.debugCommand(`go movetime ${this.config.movetime}`, analysis);
        this.send(`go movetime ${this.config.movetime}`);
    }
    dispatchQueuedAnalysisIfReady() {
        if (this.status !== "ready" || this.queuedAnalysis === null)
            return;
        const analysis = this.queuedAnalysis;
        this.queuedAnalysis = null;
        this.beginAnalysis(analysis);
    }
    replaceQueuedAnalysis(next) {
        if (this.queuedAnalysis !== null) {
            this.emitInvalidated(this.queuedAnalysis);
        }
        this.queuedAnalysis = next;
    }
    emitInvalidated(analysis) {
        this.onResult(buildResult(analysis, "invalidated"));
    }
    clearAnalysisState() {
        this.currentAnalysis = null;
        this.queuedAnalysis = null;
        this.staleBestmoveRestartPending = false;
    }
    send(message) {
        if (this.worker === null)
            return;
        try {
            this.worker.postMessage(message);
        }
        catch (error) {
            this.handleWorkerError(error);
        }
    }
    safeTerminateWorker() {
        try {
            this.worker?.terminate();
        }
        catch {
            // Ignore worker cleanup errors during shutdown.
        }
        this.worker = null;
    }
    setStatus(status) {
        this.status = status;
        this.onStatusChange?.(status);
    }
    debugCommand(command, analysis) {
        console.debug(`[BoardRelay Engine] UCI command analysisId=${analysis.analysisId} positionId=${analysis.positionId} status=${this.status} ${command}`);
    }
    debugUci(phase, detail) {
        const analysis = this.currentAnalysis;
        console.debug(`[BoardRelay Engine] RAW UCI phase=${phase} analysisId=${analysis?.analysisId ?? "unavailable"} positionId=${analysis?.positionId ?? "unavailable"} status=${this.status} ${detail}`);
    }
    debugError(phase, error) {
        const message = error instanceof Error ? error.message : String(error);
        const stack = error instanceof Error ? error.stack ?? "unavailable" : "unavailable";
        const analysis = this.currentAnalysis;
        console.error(`[BoardRelay Engine] ERROR phase=${phase} analysisId=${analysis?.analysisId ?? "unavailable"} positionId=${analysis?.positionId ?? "unavailable"} status=${this.status} message=${message}\n${stack}`);
    }
}
//# sourceMappingURL=stockfishController.js.map