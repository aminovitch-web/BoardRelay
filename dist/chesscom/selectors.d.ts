export declare const SELECTORS: {
    readonly BOARD_LAYOUT: "#board-layout-chessboard";
    readonly BOARD: "wc-chess-board#board-single";
    readonly PIECE: ".piece";
    readonly CLOCK: ".clock-component";
    readonly ACTIVE_CLOCK: ".clock-component.clock-player-turn";
    readonly CLOCK_TIME: '.clock-time-monospace[role="timer"]';
    readonly CAPTURED: "wc-captured-pieces";
    readonly CAPTURED_ENTRY: '[class*="captured-pieces-"]';
    readonly CAPTURED_SCORE: ".captured-pieces-score";
    readonly PLAYER_TOP: "#board-layout-player-top";
    readonly PLAYER_BOTTOM: "#board-layout-player-bottom";
    readonly PLAYER_USERNAME: '[data-test-element="user-tagline-username"]';
    readonly PLAYER_RATING: '[class*="cc-user-rating-"]';
    readonly AUTHENTICATED_MEMBER_LINK: 'a.sidebar-link.cc-button-component[href*="/member/"]';
    readonly MOVE_HISTORY_WRAPPER: 'wc-mode-swap-move-list[board-id="board-single"]';
    readonly MOVE_HISTORY_LIST: 'wc-simple-move-list.move-list.chessboard-pkg-move-list-component[board-id="board-single"]';
    readonly MOVE_HISTORY_ROWS: '.main-line-row.move-list-row[data-whole-move-number]';
    readonly MOVE_HISTORY_WHITE_NODE: '.node.white-move.main-line-ply[data-node]';
    readonly MOVE_HISTORY_BLACK_NODE: '.node.black-move.main-line-ply[data-node]';
    readonly MOVE_HISTORY_CONTENT: ".node-highlight-content";
    readonly MOVE_HISTORY_WHITE_CONTENT: ".node-highlight-content";
    readonly MOVE_HISTORY_BLACK_CONTENT: ".node-highlight-content";
};
export declare const CLASS_NAMES: {
    readonly DRAGGING: "dragging";
    readonly CLOCK_WHITE: "clock-white";
    readonly CLOCK_BLACK: "clock-black";
    readonly CLOCK_TOP: "clock-top";
    readonly CLOCK_BOTTOM: "clock-bottom";
    readonly PIECES: {
        readonly wp: {
            readonly color: "white";
            readonly type: "pawn";
        };
        readonly wn: {
            readonly color: "white";
            readonly type: "knight";
        };
        readonly wb: {
            readonly color: "white";
            readonly type: "bishop";
        };
        readonly wr: {
            readonly color: "white";
            readonly type: "rook";
        };
        readonly wq: {
            readonly color: "white";
            readonly type: "queen";
        };
        readonly wk: {
            readonly color: "white";
            readonly type: "king";
        };
        readonly bp: {
            readonly color: "black";
            readonly type: "pawn";
        };
        readonly bn: {
            readonly color: "black";
            readonly type: "knight";
        };
        readonly bb: {
            readonly color: "black";
            readonly type: "bishop";
        };
        readonly br: {
            readonly color: "black";
            readonly type: "rook";
        };
        readonly bq: {
            readonly color: "black";
            readonly type: "queen";
        };
        readonly bk: {
            readonly color: "black";
            readonly type: "king";
        };
    };
};
export declare const ATTRIBUTE_NAMES: {
    readonly CLASS: "class";
    readonly ID: "id";
    readonly PLAYER_COLOR: "player-color";
};
