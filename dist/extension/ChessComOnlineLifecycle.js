import { ChessComOnlineAdapter, } from "../chesscom/ChessComOnlineAdapter.js";
import { ATTRIBUTE_NAMES, SELECTORS } from "../chesscom/selectors.js";
import { reportLifecycleError } from "../diagnostics/lifecycleDiagnostics.js";
import { consoleLogger } from "../diagnostics/logger.js";
import { monotonicNow } from "../diagnostics/monotonicTime.js";
import { ChessGameState, } from "../chess/ChessGameState.js";
import { Chess, } from "../chess/chessJs.js";
import { formatChessObservationDiagnostics, formatChessStateDiagnostics, formatChessTurnMismatch, } from "../chess/chessDiagnostics.js";
import { formatEngineError, formatEngineModeBlocked, formatEngineResult, formatEngineStatus, } from "../engine/engineDiagnostics.js";
import { checkModeGuard, readConfiguredAppMode, writeConfiguredAppMode, } from "../engine/modeGuard.js";
import { createRuntimeEngineController } from "../engine/runtimeEngineController.js";
import { createBoardRelayOverlayController } from "../overlay/overlayController.js";
import { createInitialBoardRelayOverlayViewModel, mapEngineStatus, } from "../overlay/overlayTypes.js";
import { reconstructChessHistory, } from "../chess/ChessHistoryReconstructor.js";
import { formatChessHistoryReconstructionAttempt, formatChessHistoryReconstructionDiagnostics, formatChessHistoryReconstructionSucceeded, formatMoveHistorySnapshotDiagnostics, } from "../chess/chessReconstructionDiagnostics.js";
import { compareCapturedPieces, formatSnapshotDiagnostics, formatStateMismatch, } from "../chesscom/onlineDiagnostics.js";
import { deriveClockContext, deriveGameStateSummary, formatAuthenticatedIdentity, formatClockContext, formatGameStateSummary, formatPlayerContext, formatPlayerContextMismatch, } from "../chesscom/playerDiagnostics.js";
import { extractChessComGameId, formatGameContext, } from "./gameContext.js";
/** Reconcile on the next task without allowing continuous DOM noise to postpone it. */
export const DEFAULT_LIFECYCLE_RECONCILE_MS = 0;
const browserRuntime = {
    schedule: (callback, delayMs) => globalThis.setTimeout(callback, delayMs),
    cancel: (handle) => globalThis.clearTimeout(handle),
};
const nativeObserverFactory = (onDirty) => {
    if (typeof MutationObserver === "undefined") {
        throw new Error("MutationObserver is unavailable in this runtime");
    }
    return new MutationObserver(() => onDirty());
};
const defaultAdapterFactory = (root, logger) => (new ChessComOnlineAdapter({ root, logger }));
const defaultChessGameStateFactory = () => new ChessGameState();
const defaultUrlProvider = () => (typeof globalThis.location === "undefined" ? "" : globalThis.location.href);
function ownerDocument(root) {
    if ("body" in root && "createElement" in root) {
        return root;
    }
    return root.ownerDocument ?? null;
}
function defaultEngineControllerFactory(_config) {
    return (callbacks) => createRuntimeEngineController(callbacks);
}
const defaultOverlayControllerFactory = (root, logger, options) => {
    const document = ownerDocument(root);
    if (document === null) {
        throw new Error("Overlay document is unavailable");
    }
    return createBoardRelayOverlayController(document, logger, options);
};
function parseUciMove(value) {
    const match = /^([a-h][1-8])([a-h][1-8])([qrbn])?$/i.exec(value.trim());
    if (match === null)
        return null;
    const from = match[1]?.toLowerCase();
    const to = match[2]?.toLowerCase();
    const promotion = match[3]?.toLowerCase();
    if (from === undefined || to === undefined)
        return null;
    return promotion === undefined
        ? { from, to }
        : { from, to, promotion };
}
function isLegalBestmoveForFen(fen, bestmove) {
    const parsed = parseUciMove(bestmove);
    if (parsed === null)
        return false;
    try {
        const chess = new Chess(fen);
        return chess.move(parsed, { strict: true }) !== null;
    }
    catch {
        return false;
    }
}
function isLegalPvForFen(fen, pv) {
    if (pv.length === 0)
        return true;
    try {
        const chess = new Chess(fen);
        for (const move of pv) {
            const parsed = parseUciMove(move);
            if (parsed === null)
                return false;
            if (chess.move(parsed, { strict: true }) === null)
                return false;
        }
        return true;
    }
    catch {
        return false;
    }
}
export class ChessComOnlineLifecycle {
    root;
    adapterFactory;
    observerFactory;
    runtime;
    logger;
    reconcileMs;
    now;
    urlProvider;
    modeProvider;
    chessGameState;
    engineControllerFactory;
    overlayControllerFactory;
    boardInstances = new WeakMap();
    observer = null;
    reconcileHandle = null;
    activeBoard = null;
    activeAdapter = null;
    cleanupPending = false;
    running = false;
    nextBoardInstance = 1;
    observerSequence = 0;
    activeBoardInstance = 0;
    activeObserverInstance = 0;
    activeObserverStartedAtMs = null;
    lastObserverAgeMs = 0;
    activeConcreteGameId = null;
    pendingFullResyncSnapshot = null;
    chessSnapshotSequence = 0;
    sessionEpoch = 0;
    boardRevision = 0;
    historyRevision = 0;
    latestBoardSnapshot = null;
    latestMoveHistory = null;
    engineController = null;
    lastAnalyzedFen = null;
    lastAnalyzedGameId = null;
    lastAnalyzedSessionEpoch = -1;
    lastEngineBlockedSignature = null;
    activeEngineResultBinding = null;
    overlayController = null;
    overlayViewModel;
    constructor(options) {
        this.root = options.root;
        this.adapterFactory = options.adapterFactory ?? defaultAdapterFactory;
        this.chessGameState = (options.chessGameStateFactory ?? defaultChessGameStateFactory)();
        this.engineControllerFactory = options.engineControllerFactory
            ?? defaultEngineControllerFactory(options.engineAnalysisConfig);
        this.overlayControllerFactory = options.overlayControllerFactory
            ?? defaultOverlayControllerFactory;
        this.observerFactory = options.observerFactory ?? nativeObserverFactory;
        this.runtime = options.runtime ?? browserRuntime;
        this.logger = options.logger ?? consoleLogger;
        this.reconcileMs = options.reconcileMs ?? DEFAULT_LIFECYCLE_RECONCILE_MS;
        this.now = options.now ?? monotonicNow;
        this.urlProvider = options.urlProvider ?? defaultUrlProvider;
        this.modeProvider = options.modeProvider ?? (() => readConfiguredAppMode(this.root));
        this.overlayViewModel = createInitialBoardRelayOverlayViewModel(this.readMode());
    }
    start() {
        if (this.running || this.observer !== null)
            return false;
        this.running = true;
        try {
            this.observer = this.observerFactory(() => this.scheduleReconcile());
            this.observer.observe(this.root, {
                attributes: true,
                attributeFilter: [ATTRIBUTE_NAMES.ID],
                childList: true,
                subtree: true,
            });
        }
        catch (cause) {
            this.running = false;
            const observer = this.observer;
            try {
                observer?.disconnect();
                this.observer = null;
            }
            catch (cleanupCause) {
                reportLifecycleError(this.logger, "Lifecycle observer cleanup failed", cleanupCause);
            }
            reportLifecycleError(this.logger, "Lifecycle start failed", cause);
            return false;
        }
        this.logger.info("Adapter started");
        this.updateOverlay((viewModel) => {
            viewModel.connection = "WAITING";
            viewModel.mode = this.readMode();
        });
        this.reconcile();
        return true;
    }
    stop() {
        if (!this.running
            && this.reconcileHandle === null
            && this.observer === null
            && this.activeAdapter === null)
            return true;
        this.running = false;
        let clean = true;
        if (this.reconcileHandle !== null) {
            const handle = this.reconcileHandle;
            try {
                this.runtime.cancel(handle);
                this.reconcileHandle = null;
            }
            catch (cause) {
                clean = false;
                reportLifecycleError(this.logger, "Lifecycle cancel failed", cause);
            }
        }
        const observer = this.observer;
        try {
            observer?.disconnect();
            this.observer = null;
        }
        catch (cause) {
            clean = false;
            reportLifecycleError(this.logger, "Lifecycle observer disconnect failed", cause);
        }
        if (!this.disconnectActive("lifecycle stopped")) {
            this.cleanupPending = true;
            clean = false;
        }
        else {
            this.cleanupPending = false;
        }
        this.disposeEngineController();
        this.disposeOverlayController();
        return clean
            && this.reconcileHandle === null
            && this.observer === null
            && this.activeAdapter === null;
    }
    scheduleReconcile() {
        if (!this.running || this.reconcileHandle !== null)
            return;
        try {
            this.reconcileHandle = this.runtime.schedule(() => {
                this.reconcileHandle = null;
                if (this.running)
                    this.reconcile();
            }, this.reconcileMs);
        }
        catch (cause) {
            reportLifecycleError(this.logger, "Lifecycle schedule failed", cause);
        }
    }
    reconcile() {
        let candidate;
        try {
            candidate = this.root.querySelector(SELECTORS.BOARD);
        }
        catch (cause) {
            reportLifecycleError(this.logger, "Board detection failed", cause);
            return;
        }
        if (this.cleanupPending) {
            if (!this.disconnectActive("failed connection"))
                return;
            this.cleanupPending = false;
        }
        if (candidate === this.activeBoard) {
            this.syncOverlayWithCurrentState();
            return;
        }
        if (this.activeAdapter !== null) {
            const reason = candidate === null ? "board removed" : "board replaced";
            if (!this.disconnectActive(reason))
                return;
        }
        if (candidate !== null)
            this.connectBoard(candidate);
    }
    connectBoard(board) {
        this.logger.info("Board detected");
        this.updateOverlay((viewModel) => {
            viewModel.connection = "CONNECTED";
        });
        let adapter;
        try {
            adapter = this.adapterFactory(this.root, this.logger);
        }
        catch (cause) {
            reportLifecycleError(this.logger, "Adapter creation failed", cause);
            return;
        }
        this.activeBoard = board;
        this.activeAdapter = adapter;
        this.resetChessSession();
        this.activeBoardInstance = this.getBoardInstance(board);
        this.activeObserverInstance = ++this.observerSequence;
        this.activeObserverStartedAtMs = null;
        this.lastObserverAgeMs = 0;
        this.initializeObserverClock();
        try {
            const connected = adapter.connect(this.handlersFor(adapter));
            if (connected)
                return;
            this.logger.warn("Adapter connection deferred");
            this.updateOverlay((viewModel) => {
                viewModel.connection = "WAITING";
            });
            this.cleanupFailedConnection(adapter);
        }
        catch (cause) {
            reportLifecycleError(this.logger, "Adapter connect failed", cause);
            this.updateOverlay((viewModel) => {
                viewModel.connection = "ERROR";
            });
            this.cleanupFailedConnection(adapter);
        }
    }
    cleanupFailedConnection(adapter) {
        try {
            adapter.disconnect();
        }
        catch (cause) {
            this.cleanupPending = true;
            reportLifecycleError(this.logger, "Adapter cleanup failed", cause);
            return;
        }
        this.activeBoard = null;
        this.activeAdapter = null;
        this.resetChessSession();
        this.clearActiveContext();
        this.cleanupPending = false;
        this.updateOverlay((viewModel) => {
            viewModel.connection = "WAITING";
        });
    }
    disconnectActive(reason) {
        const adapter = this.activeAdapter;
        if (adapter === null) {
            this.activeBoard = null;
            this.resetChessSession();
            return true;
        }
        try {
            adapter.disconnect();
        }
        catch (cause) {
            reportLifecycleError(this.logger, "Adapter disconnect failed", cause);
            return false;
        }
        this.activeBoard = null;
        this.activeAdapter = null;
        this.resetChessSession();
        this.clearActiveContext();
        this.updateOverlay((viewModel) => {
            viewModel.connection = "WAITING";
        });
        this.logger.info(`Adapter stopped: ${reason}`);
        return true;
    }
    handlersFor(adapter) {
        return {
            onMove: () => undefined,
            onSnapshot: (snapshot) => {
                if (!this.isCurrent(adapter))
                    return;
                const context = this.pendingFullResyncSnapshot === snapshot
                    ? { domTransition: "full-resync" }
                    : {};
                this.pendingFullResyncSnapshot = null;
                this.reportSnapshot(adapter, snapshot, context);
            },
            onResync: (snapshot) => {
                if (!this.isCurrent(adapter))
                    return;
                this.pendingFullResyncSnapshot = snapshot;
                this.logger.warn(`Full resync: ${snapshot.pieces.length} pieces`);
            },
            onMoveHistory: (snapshot) => {
                if (!this.isCurrent(adapter))
                    return;
                this.reportMoveHistorySnapshot(adapter, snapshot);
            },
            onClock: (snapshot) => {
                if (!this.isCurrent(adapter))
                    return;
                this.reportClockSnapshot(adapter, snapshot);
            },
        };
    }
    isCurrent(adapter) {
        return this.running && this.activeAdapter === adapter;
    }
    reportClockSnapshot(adapter, clocks) {
        try {
            const { players } = adapter.readState(clocks.timestamp);
            const clockContext = deriveClockContext(clocks, players);
            this.updateOverlay((viewModel) => {
                if (clocks.activeColor !== null) {
                    viewModel.turn = clocks.activeColor;
                }
                viewModel.clocks = {
                    localTime: clockContext.kind === "available"
                        ? clockContext.localTime
                        : null,
                    opponentTime: clockContext.kind === "available"
                        ? clockContext.opponentTime
                        : null,
                };
            });
        }
        catch (cause) {
            reportLifecycleError(this.logger, "Clock snapshot update failed", cause);
        }
    }
    reportSnapshot(adapter, snapshot, context) {
        const url = this.readCurrentUrl();
        let chessContext = context;
        if (url !== null) {
            if (this.updateConcreteGameId(url)) {
                chessContext = {
                    ...context,
                    sessionTransition: "first-concrete-game-id",
                };
            }
            this.reportGameContext(url);
        }
        this.updateOverlay((viewModel) => {
            viewModel.game = {
                detected: this.activeConcreteGameId !== null,
                gameId: this.activeConcreteGameId,
            };
        });
        this.recordBoardSnapshot(snapshot);
        try {
            this.logger.info(formatSnapshotDiagnostics(snapshot));
        }
        catch (cause) {
            reportLifecycleError(this.logger, "Snapshot formatting failed", cause);
        }
        const chessState = this.reportChessSnapshot(snapshot, chessContext);
        if (chessState !== null) {
            this.reportAuthoritativeFen(chessState);
        }
        this.tryReconstruct(adapter, chessState);
        try {
            const { clocks, capturedPieces, players } = adapter.readState(snapshot.timestamp);
            this.logger.debug(formatAuthenticatedIdentity(players.authenticated));
            for (const mismatch of players.mismatches) {
                this.logger.warn(formatPlayerContextMismatch(mismatch));
            }
            this.logger.debug(formatPlayerContext(players));
            if (clocks.activeColor === null) {
                this.logger.warn("Turn: unavailable");
            }
            else {
                this.logger.info(`Turn: ${clocks.activeColor}`);
            }
            if (chessState !== null &&
                clocks.activeColor !== null &&
                chessState.turn !== clocks.activeColor) {
                this.logger.warn(formatChessTurnMismatch(chessState.turn, clocks.activeColor));
            }
            this.logger.info(`Clock white: ${clocks.white ?? "unavailable"}`);
            this.logger.info(`Clock black: ${clocks.black ?? "unavailable"}`);
            this.logger.debug(formatClockContext(deriveClockContext(clocks, players)));
            const clockContext = deriveClockContext(clocks, players);
            this.updateOverlay((viewModel) => {
                viewModel.mode = this.readMode();
                viewModel.localColor = players.local.color;
                viewModel.turn = chessState?.turn ?? clocks.activeColor;
                viewModel.clocks = {
                    localTime: clockContext.kind === "available"
                        ? clockContext.localTime
                        : null,
                    opponentTime: clockContext.kind === "available"
                        ? clockContext.opponentTime
                        : null,
                };
            });
            const crossCheck = compareCapturedPieces(snapshot, capturedPieces);
            if (crossCheck.kind === "mismatch") {
                this.logger.warn(formatStateMismatch(crossCheck));
            }
            else if (crossCheck.kind === "match") {
                this.logger.debug("Captured-pieces cross-check: match");
            }
            else {
                this.logger.debug(`Captured-pieces cross-check unavailable: ${crossCheck.reason}`);
            }
            this.logger.debug(formatGameStateSummary(deriveGameStateSummary(snapshot, clocks, players)));
        }
        catch (cause) {
            reportLifecycleError(this.logger, "Snapshot diagnostics failed", cause);
        }
    }
    getBoardInstance(board) {
        const existing = this.boardInstances.get(board);
        if (existing !== undefined)
            return existing;
        const created = this.nextBoardInstance++;
        this.boardInstances.set(board, created);
        return created;
    }
    reportChessSnapshot(snapshot, context) {
        try {
            const snapshotSequence = ++this.chessSnapshotSequence;
            const stateBefore = this.chessGameState.getState();
            this.reportChessObserveDiagnostic([
                "Chess observe invoked",
                `snapshotSequence: ${snapshotSequence}`,
                `gameId: ${this.activeConcreteGameId ?? "unavailable"}`,
                `boardInstance: ${this.activeBoardInstance}`,
                `trackerStatusBefore: ${stateBefore.status}`,
                `pieceCount: ${snapshot.pieces.length}`,
            ]);
            const result = this.chessGameState.observe(snapshot, context);
            const state = this.chessGameState.getState();
            this.reportChessObserveDiagnostic([
                "Chess observe completed",
                `snapshotSequence: ${snapshotSequence}`,
                `statusAfter: ${state.status}`,
                `historyLength: ${"historyLength" in state ? state.historyLength : "unavailable"}`,
                `resultKind: ${result.kind}`,
            ]);
            for (const diagnostic of formatChessObservationDiagnostics(result)) {
                if (diagnostic.level === "debug")
                    this.logger.debug(diagnostic.message);
                else if (diagnostic.level === "info")
                    this.logger.info(diagnostic.message);
                else
                    this.logger.warn(diagnostic.message);
            }
            this.updateOverlay((viewModel) => {
                this.applyChessStateToOverlay(viewModel, state);
            });
            if (state.status !== "tracking")
                return null;
            this.logger.debug(formatChessStateDiagnostics(state));
            return state;
        }
        catch (cause) {
            const state = this.readChessStateForGameBinding();
            this.updateOverlay((viewModel) => {
                this.applyChessStateToOverlay(viewModel, state);
            });
            reportLifecycleError(this.logger, "Chess state update failed", cause);
            return null;
        }
    }
    reportMoveHistorySnapshot(adapter, snapshot) {
        const bound = this.bindMoveHistorySnapshot(snapshot);
        this.latestMoveHistory = bound;
        try {
            this.logger.info(formatMoveHistorySnapshotDiagnostics(bound));
        }
        catch (cause) {
            reportLifecycleError(this.logger, "Move history diagnostics failed", cause);
        }
        this.updateOverlay((viewModel) => {
            viewModel.chess = {
                ...viewModel.chess,
                historyLength: bound.plies.length,
            };
            if (this.readChessStateForGameBinding()?.status === "reconstruction-required") {
                viewModel.reconstruction = bound.status === "history-ready"
                    ? "reconstructing"
                    : "waiting-history";
            }
        });
        this.tryReconstruct(adapter);
    }
    bindMoveHistorySnapshot(snapshot) {
        const base = {
            gameId: this.activeConcreteGameId,
            sessionEpoch: this.sessionEpoch,
            revision: ++this.historyRevision,
            timestamp: snapshot.timestamp,
            source: snapshot.source,
            observedBoardRevision: this.boardRevision,
            plies: snapshot.plies.map((ply) => ({ ...ply })),
        };
        if (snapshot.status === "history-ready") {
            return {
                ...base,
                status: "history-ready",
                completeFromStart: true,
                reason: null,
            };
        }
        return {
            ...base,
            status: snapshot.status,
            completeFromStart: snapshot.completeFromStart,
            reason: snapshot.reason ?? "history-malformed",
        };
    }
    recordBoardSnapshot(snapshot) {
        this.latestBoardSnapshot = snapshot;
        this.boardRevision++;
    }
    tryReconstruct(adapter, currentState = null) {
        const state = currentState ?? this.readChessStateForGameBinding();
        if (state === null || state.status !== "reconstruction-required")
            return;
        if (this.latestBoardSnapshot === null || this.latestMoveHistory === null)
            return;
        if (this.latestMoveHistory.observedBoardRevision !== this.boardRevision) {
            this.updateOverlay((viewModel) => {
                viewModel.reconstruction = "waiting-history";
            });
            try {
                adapter.refreshMoveHistory();
            }
            catch (cause) {
                reportLifecycleError(this.logger, "Move history refresh failed", cause);
            }
            return;
        }
        const result = reconstructChessHistory({
            history: this.latestMoveHistory,
            observedBoard: this.latestBoardSnapshot,
            expectedGameId: this.activeConcreteGameId,
            expectedSessionEpoch: this.sessionEpoch,
            boardRevision: this.boardRevision,
        });
        if (result.kind !== "candidate-ready") {
            if (result.kind === "deferred") {
                this.updateOverlay((viewModel) => {
                    viewModel.reconstruction = "waiting-history";
                });
            }
            this.reportReconstructionResult(result);
            return;
        }
        this.updateOverlay((viewModel) => {
            viewModel.reconstruction = "reconstructing";
        });
        try {
            this.logger.info(formatChessHistoryReconstructionAttempt({
                gameId: this.activeConcreteGameId,
                sessionEpoch: this.sessionEpoch,
                historyRevision: this.latestMoveHistory.revision,
                boardRevision: this.boardRevision,
                historyPlies: this.latestMoveHistory.plies.length,
                boardPieces: this.latestBoardSnapshot.pieces.length,
            }));
        }
        catch (cause) {
            reportLifecycleError(this.logger, "Chess reconstruction diagnostics failed", cause);
        }
        this.reportReconstructionResult(result);
        const adoption = this.chessGameState.adoptReconstruction(result.candidate, this.latestBoardSnapshot);
        if (adoption.kind !== "reconstructed") {
            this.logger.warn([
                "Chess reconstruction rejected",
                `reason: ${adoption.reason}`,
            ].join("\n"));
            this.updateOverlay((viewModel) => {
                viewModel.reconstruction = "unavailable";
            });
            return;
        }
        this.logger.info(formatChessHistoryReconstructionSucceeded(result.candidate));
        this.logger.debug(formatChessStateDiagnostics(adoption.state));
        this.updateOverlay((viewModel) => {
            viewModel.chess = {
                status: adoption.state.status,
                historyLength: adoption.state.historyLength,
                fen: adoption.state.fen,
            };
            viewModel.reconstruction = "succeeded";
        });
        this.reportAuthoritativeFen(adoption.state);
    }
    reportReconstructionResult(result) {
        try {
            const message = formatChessHistoryReconstructionDiagnostics(result);
            if (result.kind === "deferred") {
                this.logger.info(message);
                return;
            }
            if (result.kind === "rejected") {
                this.logger.warn(message);
                return;
            }
            this.logger.debug(message);
        }
        catch (cause) {
            reportLifecycleError(this.logger, "Chess reconstruction diagnostics failed", cause);
        }
    }
    updateConcreteGameId(url) {
        const gameId = extractChessComGameId(url);
        if (gameId === null)
            return false;
        if (this.activeConcreteGameId === null) {
            const state = this.readChessStateForGameBinding();
            if (state?.status === "reconstruction-required"
                || state?.status === "desynced") {
                this.resetObservationSession();
                this.pendingFullResyncSnapshot = null;
                this.reportChessStateReset([
                    "Chess state reset",
                    "reason: first-concrete-game-id-after-unreliable-state",
                    `previousStatus: ${state.status}`,
                    `gameId: ${gameId}`,
                ]);
            }
            this.activeConcreteGameId = gameId;
            return true;
        }
        if (this.activeConcreteGameId === gameId)
            return false;
        const previousGameId = this.activeConcreteGameId;
        this.resetObservationSession();
        this.pendingFullResyncSnapshot = null;
        this.activeConcreteGameId = gameId;
        this.reportChessStateReset([
            "Chess state reset",
            "reason: concrete-game-id-changed",
            `previousGameId: ${previousGameId}`,
            `gameId: ${gameId}`,
        ]);
        return false;
    }
    resetChessSession() {
        this.resetObservationSession();
        this.activeConcreteGameId = null;
        this.pendingFullResyncSnapshot = null;
    }
    resetObservationSession() {
        this.sessionEpoch++;
        this.latestBoardSnapshot = null;
        this.latestMoveHistory = null;
        this.boardRevision = 0;
        this.historyRevision = 0;
        this.lastAnalyzedFen = null;
        this.lastAnalyzedGameId = null;
        this.lastAnalyzedSessionEpoch = -1;
        this.lastEngineBlockedSignature = null;
        this.activeEngineResultBinding = null;
        this.stopEngineAnalysis();
        this.resetChessState();
        this.updateOverlay((viewModel) => {
            const mode = this.readMode();
            const reset = createInitialBoardRelayOverlayViewModel(mode);
            viewModel.mode = reset.mode;
            viewModel.game = reset.game;
            viewModel.localColor = reset.localColor;
            viewModel.turn = reset.turn;
            viewModel.clocks = reset.clocks;
            viewModel.chess = reset.chess;
            viewModel.reconstruction = reset.reconstruction;
            viewModel.engine = reset.engine;
            viewModel.connection = this.activeAdapter === null ? "WAITING" : viewModel.connection;
        });
    }
    readChessStateForGameBinding() {
        try {
            return this.chessGameState.getState();
        }
        catch (cause) {
            reportLifecycleError(this.logger, "Chess state update failed", cause);
            return null;
        }
    }
    resetChessState() {
        try {
            this.chessGameState.reset();
            this.chessSnapshotSequence = 0;
        }
        catch (cause) {
            reportLifecycleError(this.logger, "Chess state update failed", cause);
        }
    }
    reportChessObserveDiagnostic(lines) {
        try {
            this.logger.info(lines.join("\n"));
        }
        catch (cause) {
            reportLifecycleError(this.logger, "Chess observe diagnostics failed", cause);
        }
    }
    reportChessStateReset(lines) {
        try {
            this.logger.info(lines.join("\n"));
        }
        catch (cause) {
            reportLifecycleError(this.logger, "Chess state reset diagnostics failed", cause);
        }
    }
    readCurrentUrl() {
        try {
            return this.urlProvider();
        }
        catch (cause) {
            reportLifecycleError(this.logger, "Game context diagnostics failed", cause);
            return null;
        }
    }
    reportGameContext(url) {
        try {
            const now = this.readDiagnosticClock();
            if (this.activeObserverStartedAtMs === null) {
                this.activeObserverStartedAtMs = now;
            }
            const measuredAge = Math.round(now - this.activeObserverStartedAtMs);
            this.lastObserverAgeMs = Math.max(this.lastObserverAgeMs, measuredAge, 0);
            this.logger.debug(formatGameContext({
                url,
                boardInstance: this.activeBoardInstance,
                observerInstance: this.activeObserverInstance,
                observerAgeMs: this.lastObserverAgeMs,
            }));
        }
        catch (cause) {
            reportLifecycleError(this.logger, "Game context diagnostics failed", cause);
        }
    }
    initializeObserverClock() {
        try {
            this.activeObserverStartedAtMs = this.readDiagnosticClock();
        }
        catch (cause) {
            reportLifecycleError(this.logger, "Game context clock initialization failed", cause);
        }
    }
    readDiagnosticClock() {
        const value = this.now();
        if (!Number.isFinite(value))
            throw new Error("Diagnostic clock returned a non-finite value");
        return value;
    }
    clearActiveContext() {
        this.activeBoardInstance = 0;
        this.activeObserverInstance = 0;
        this.activeObserverStartedAtMs = null;
        this.lastObserverAgeMs = 0;
    }
    reportAuthoritativeFen(state) {
        const mode = this.readMode();
        const guard = checkModeGuard(mode);
        const blockedSignature = [
            this.sessionEpoch,
            this.activeConcreteGameId ?? "unavailable",
            state.fen,
            mode,
        ].join("|");
        if (!guard.allowed) {
            this.stopEngineAnalysis();
            this.updateOverlay((viewModel) => {
                viewModel.mode = mode;
                viewModel.engine = {
                    status: "blocked",
                    modeBlocked: true,
                    analysisStatus: null,
                    analysisId: null,
                    positionId: null,
                    depth: null,
                    scoreCp: null,
                    scoreMate: null,
                    bestmove: null,
                    pv: [],
                    blockedReason: mode,
                };
            });
            if (this.lastEngineBlockedSignature !== blockedSignature) {
                this.lastEngineBlockedSignature = blockedSignature;
                this.logger.debug(formatEngineModeBlocked(mode, guard.reason));
            }
            return;
        }
        this.lastEngineBlockedSignature = null;
        if (this.lastAnalyzedSessionEpoch === this.sessionEpoch
            && this.lastAnalyzedGameId === this.activeConcreteGameId
            && this.lastAnalyzedFen === state.fen) {
            return;
        }
        this.prepareEngineOverlayForNewPosition(state.fen);
        const controller = this.ensureEngineController();
        if (controller === null)
            return;
        const status = controller.getStatus();
        if (status === "idle" || status === "error") {
            controller.start();
        }
        controller.analyze(state.fen);
        this.lastAnalyzedFen = state.fen;
        this.lastAnalyzedGameId = this.activeConcreteGameId;
        this.lastAnalyzedSessionEpoch = this.sessionEpoch;
    }
    ensureEngineController() {
        if (this.engineController !== null)
            return this.engineController;
        try {
            this.engineController = this.engineControllerFactory(this.engineCallbacks());
            return this.engineController;
        }
        catch (cause) {
            reportLifecycleError(this.logger, "Stockfish controller creation failed", cause);
            return null;
        }
    }
    engineCallbacks() {
        return {
            onResult: (result) => {
                const rejection = this.rejectEngineResultIfNeeded(result);
                if (rejection !== null) {
                    this.logger.warn(rejection);
                    return;
                }
                try {
                    const message = formatEngineResult(result);
                    if (result.status === "completed") {
                        this.logger.info(message);
                    }
                    else {
                        this.logger.debug(message);
                    }
                }
                catch (cause) {
                    reportLifecycleError(this.logger, "Stockfish diagnostics failed", cause);
                }
                this.updateOverlay((viewModel) => {
                    viewModel.engine = {
                        ...viewModel.engine,
                        status: viewModel.engine.status === "blocked"
                            ? "ready"
                            : viewModel.engine.status,
                        modeBlocked: false,
                        analysisStatus: result.status,
                        analysisId: result.analysisId,
                        positionId: result.positionId,
                        depth: result.depth,
                        scoreCp: result.score?.type === "cp" ? result.score.cp ?? null : null,
                        scoreMate: result.score?.type === "mate" ? result.score.mate ?? null : null,
                        bestmove: result.bestmove,
                        pv: [...result.pv],
                        blockedReason: null,
                    };
                });
                this.logger.debug([
                    "Stockfish overlay synchronized",
                    `status: ${result.status}`,
                    `analysisId: ${result.analysisId}`,
                    `positionId: ${result.positionId}`,
                    `bestmove: ${result.bestmove ?? "unavailable"}`,
                ].join("\n"));
            },
            onError: (error) => {
                this.logger.error(formatEngineError("lifecycle-callback", error, {
                    analysisId: this.activeEngineResultBinding?.analysisId ?? null,
                    positionId: this.activeEngineResultBinding?.positionId ?? null,
                    controllerStatus: this.engineController?.getStatus() ?? "unavailable",
                    overlayStatus: this.overlayViewModel.engine.status,
                }));
                this.updateOverlay((viewModel) => {
                    viewModel.engine = {
                        ...viewModel.engine,
                        status: "error",
                        modeBlocked: false,
                        blockedReason: null,
                    };
                });
            },
            onStatusChange: (status) => {
                try {
                    this.logger.debug(formatEngineStatus(status));
                }
                catch (cause) {
                    reportLifecycleError(this.logger, "Stockfish diagnostics failed", cause);
                }
                this.updateOverlay((viewModel) => {
                    viewModel.engine = {
                        ...viewModel.engine,
                        status: mapEngineStatus(status),
                        modeBlocked: false,
                        blockedReason: null,
                    };
                });
            },
        };
    }
    prepareEngineOverlayForNewPosition(fen) {
        this.activeEngineResultBinding = {
            fen,
            analysisId: null,
            positionId: null,
        };
        this.updateOverlay((viewModel) => {
            viewModel.engine = {
                ...viewModel.engine,
                analysisStatus: null,
                analysisId: null,
                positionId: null,
                depth: null,
                scoreCp: null,
                scoreMate: null,
                bestmove: null,
                pv: [],
                blockedReason: null,
            };
        });
        this.logger.debug([
            "Stockfish analysis context reset",
            `fen: ${fen}`,
            "analysisId: unavailable",
            "positionId: unavailable",
        ].join("\n"));
    }
    rejectEngineResultIfNeeded(result) {
        const binding = this.activeEngineResultBinding;
        if (binding === null) {
            return [
                "stale-result-rejected",
                "reason: no-active-engine-binding",
                `analysisId: ${result.analysisId}`,
                `positionId: ${result.positionId}`,
                `fen: ${result.fen}`,
            ].join("\n");
        }
        if (result.fen !== binding.fen) {
            return [
                "stale-result-rejected",
                "reason: fen-mismatch",
                `expectedFen: ${binding.fen}`,
                `incomingFen: ${result.fen}`,
                `analysisId: ${result.analysisId}`,
                `positionId: ${result.positionId}`,
            ].join("\n");
        }
        if (binding.analysisId !== null && result.analysisId !== binding.analysisId) {
            return [
                "stale-result-rejected",
                "reason: analysisId-mismatch",
                `expectedAnalysisId: ${binding.analysisId}`,
                `incomingAnalysisId: ${result.analysisId}`,
                `positionId: ${result.positionId}`,
                `fen: ${result.fen}`,
            ].join("\n");
        }
        if (binding.positionId !== null && result.positionId !== binding.positionId) {
            return [
                "stale-result-rejected",
                "reason: positionId-mismatch",
                `analysisId: ${result.analysisId}`,
                `expectedPositionId: ${binding.positionId}`,
                `incomingPositionId: ${result.positionId}`,
                `fen: ${result.fen}`,
            ].join("\n");
        }
        if (result.bestmove !== null && !isLegalBestmoveForFen(result.fen, result.bestmove)) {
            return [
                "engine-result-legality-rejected",
                `analysisId: ${result.analysisId}`,
                `positionId: ${result.positionId}`,
                `fen: ${result.fen}`,
                `bestmove: ${result.bestmove}`,
            ].join("\n");
        }
        if (!isLegalPvForFen(result.fen, result.pv)) {
            return [
                "engine-result-legality-rejected",
                `analysisId: ${result.analysisId}`,
                `positionId: ${result.positionId}`,
                `fen: ${result.fen}`,
                `pv: ${result.pv.length === 0 ? "unavailable" : result.pv.join(" ")}`,
            ].join("\n");
        }
        this.activeEngineResultBinding = {
            fen: binding.fen,
            analysisId: result.analysisId,
            positionId: result.positionId,
        };
        this.logger.debug([
            "engine-result-accepted",
            `analysisId: ${result.analysisId}`,
            `positionId: ${result.positionId}`,
            `fen: ${result.fen}`,
        ].join("\n"));
        return null;
    }
    stopEngineAnalysis() {
        const controller = this.engineController;
        if (controller === null)
            return;
        const status = controller.getStatus();
        if (status === "idle"
            || status === "disposed"
            || status === "error") {
            return;
        }
        try {
            controller.stop();
        }
        catch (cause) {
            reportLifecycleError(this.logger, "Stockfish stop failed", cause);
        }
    }
    disposeEngineController() {
        const controller = this.engineController;
        if (controller === null)
            return;
        try {
            controller.dispose();
        }
        catch (cause) {
            reportLifecycleError(this.logger, "Stockfish dispose failed", cause);
        }
        finally {
            this.engineController = null;
            this.lastAnalyzedFen = null;
            this.lastAnalyzedGameId = null;
            this.lastAnalyzedSessionEpoch = -1;
            this.lastEngineBlockedSignature = null;
        }
    }
    readMode() {
        try {
            return this.modeProvider();
        }
        catch (cause) {
            reportLifecycleError(this.logger, "Stockfish mode read failed", cause);
            return "HUMAN_LIVE";
        }
    }
    applyRequestedMode(mode) {
        const appliedMode = writeConfiguredAppMode(this.root, mode);
        if (appliedMode === null)
            return null;
        this.syncOverlayWithCurrentState();
        return this.readMode();
    }
    updateOverlay(mutate) {
        try {
            const controller = this.ensureOverlayController();
            if (controller === null)
                return;
            mutate(this.overlayViewModel);
            controller.update(this.overlayViewModel);
        }
        catch (cause) {
            reportLifecycleError(this.logger, "Overlay update failed", cause);
        }
    }
    ensureOverlayController() {
        if (this.overlayController !== null)
            return this.overlayController;
        try {
            this.overlayController = this.overlayControllerFactory(this.root, this.logger, {
                onModeChange: (mode) => this.applyRequestedMode(mode),
            });
            return this.overlayController;
        }
        catch (cause) {
            reportLifecycleError(this.logger, "Overlay controller creation failed", cause);
            return null;
        }
    }
    disposeOverlayController() {
        if (this.overlayController === null)
            return;
        try {
            this.overlayController.dispose();
        }
        catch (cause) {
            reportLifecycleError(this.logger, "Overlay dispose failed", cause);
        }
        finally {
            this.overlayController = null;
        }
    }
    syncOverlayWithCurrentState() {
        const state = this.readChessStateForGameBinding();
        const mode = this.readMode();
        this.updateOverlay((viewModel) => {
            viewModel.mode = mode;
            viewModel.connection = this.readConnectionStatus();
            viewModel.game = {
                detected: this.activeConcreteGameId !== null,
                gameId: this.activeConcreteGameId,
            };
            this.applyChessStateToOverlay(viewModel, state);
        });
        if (state?.status === "tracking") {
            this.reportAuthoritativeFen(state);
        }
    }
    applyChessStateToOverlay(viewModel, state) {
        viewModel.chess = {
            status: state?.status ?? "idle",
            historyLength: state !== null && "historyLength" in state
                ? state.historyLength
                : viewModel.chess.historyLength,
            fen: state !== null && "fen" in state ? state.fen : null,
        };
        if (state?.status === "reconstruction-required") {
            viewModel.reconstruction = "waiting-history";
            return;
        }
        if (state?.status === "tracking") {
            if (viewModel.reconstruction !== "succeeded") {
                viewModel.reconstruction = "idle";
            }
            return;
        }
        viewModel.reconstruction = "unavailable";
    }
    readConnectionStatus() {
        if (!this.running)
            return "WAITING";
        return this.activeAdapter === null ? "WAITING" : "CONNECTED";
    }
}
//# sourceMappingURL=ChessComOnlineLifecycle.js.map