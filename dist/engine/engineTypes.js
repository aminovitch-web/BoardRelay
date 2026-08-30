/**
 * BoardRelay Engine Layer – Type definitions.
 *
 * These types represent the authoritative engine analysis result produced by
 * StockfishController. They are intentionally decoupled from raw UCI strings.
 */
export const APP_MODES = [
    "HUMAN_LIVE",
    "BOT",
    "TRAINING",
    "ANALYSIS",
    "POST_GAME",
];
export const DEFAULT_ENGINE_CONFIG = {
    movetime: 500,
};
//# sourceMappingURL=engineTypes.js.map