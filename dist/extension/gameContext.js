function parseUrl(value) {
    try {
        return new URL(value, "https://www.chess.com");
    }
    catch {
        return null;
    }
}
export function extractChessComGameId(value) {
    const url = parseUrl(value);
    if (url === null || !["chess.com", "www.chess.com"].includes(url.hostname))
        return null;
    return /^\/game\/(?:(?:live|daily)\/)?(\d+)(?:\/|$)/.exec(url.pathname)?.[1] ?? null;
}
function formatCurrentUrl(value) {
    const url = parseUrl(value);
    if (url === null)
        return value.length === 0 ? "unavailable" : value;
    return `${url.pathname}${url.search}${url.hash}`;
}
export function formatGameContext(context) {
    const roundedObserverAgeMs = Math.round(context.observerAgeMs);
    const observerAgeMs = Number.isFinite(roundedObserverAgeMs)
        ? Math.max(0, roundedObserverAgeMs)
        : 0;
    return [
        "Game context",
        `url: ${formatCurrentUrl(context.url)}`,
        `gameId: ${extractChessComGameId(context.url) ?? "unavailable"}`,
        `boardInstance: ${context.boardInstance}`,
        `observerInstance: ${context.observerInstance}`,
        `observerAgeMs: ${observerAgeMs}`,
    ].join("\n");
}
//# sourceMappingURL=gameContext.js.map