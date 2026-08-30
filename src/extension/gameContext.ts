export interface GameContextDiagnostic {
  readonly url: string;
  readonly boardInstance: number;
  readonly observerInstance: number;
  readonly observerAgeMs: number;
}

function parseUrl(value: string): URL | null {
  try {
    return new URL(value, "https://www.chess.com");
  } catch {
    return null;
  }
}

export function extractChessComGameId(value: string): string | null {
  const url = parseUrl(value);
  if (url === null || !["chess.com", "www.chess.com"].includes(url.hostname)) return null;
  return /^\/game\/(?:(?:live|daily)\/)?(\d+)(?:\/|$)/.exec(url.pathname)?.[1] ?? null;
}

function formatCurrentUrl(value: string): string {
  const url = parseUrl(value);
  if (url === null) return value.length === 0 ? "unavailable" : value;
  return `${url.pathname}${url.search}${url.hash}`;
}

export function formatGameContext(context: GameContextDiagnostic): string {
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
