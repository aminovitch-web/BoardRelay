import { type Logger } from "../diagnostics/logger.js";
import type { BoardSnapshot, LogicalMoveEvent } from "../game/types.js";
import { type BoardReadResult } from "./boardReader.js";
import { type CapturedPiecesSnapshot } from "./capturedPiecesReader.js";
import { type ClockSnapshot } from "./clockReader.js";
import { type PlayerContext } from "./playerContextReader.js";
import { type MoveObserverRuntime, type MutationObserverFactory } from "./moveObserver.js";
import { type MoveHistoryObserverSnapshot } from "./moveHistoryReader.js";
export interface ChessComOnlineState {
    readonly board: BoardReadResult;
    readonly clocks: ClockSnapshot;
    readonly capturedPieces: CapturedPiecesSnapshot;
    readonly players: PlayerContext;
}
export interface ChessComOnlineAdapterOptions {
    readonly root: ParentNode;
    readonly observerFactory?: MutationObserverFactory;
    readonly runtime?: MoveObserverRuntime;
    readonly logger?: Logger;
    readonly stabilizationMs?: number;
}
export interface AdapterEventHandlers {
    readonly onMove: (event: LogicalMoveEvent) => void;
    readonly onSnapshot?: (snapshot: BoardSnapshot) => void;
    readonly onResync?: (snapshot: BoardSnapshot) => void;
    readonly onMoveHistory?: (snapshot: MoveHistoryObserverSnapshot) => void;
    readonly onClock?: (snapshot: ClockSnapshot) => void;
}
export declare class ChessComOnlineAdapter {
    private readonly root;
    private readonly observerFactory;
    private readonly runtime;
    private readonly logger;
    private readonly stabilizationMs;
    private moveObserver;
    private moveHistoryObserver;
    private clockObserver;
    constructor(options: ChessComOnlineAdapterOptions);
    detectBoard(): Element | null;
    readBoard(timestamp?: number): BoardReadResult;
    readState(timestamp?: number): ChessComOnlineState;
    connect(handlers: AdapterEventHandlers): boolean;
    refreshMoveHistory(): void;
    disconnect(): void;
}
