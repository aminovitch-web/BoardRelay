import assert from "node:assert/strict";
import test from "node:test";

import {
  extractChessComGameId,
  formatGameContext,
} from "../src/extension/gameContext.js";

for (const [url, expected] of [
  ["https://www.chess.com/game/173449543784", "173449543784"],
  ["https://www.chess.com/game/live/173449543784", "173449543784"],
  ["/game/daily/173449543784", "173449543784"],
  ["https://www.chess.com/play/online", null],
] as const) {
  test(`extracts the Chess.com game id from ${url}`, () => {
    assert.equal(extractChessComGameId(url), expected);
  });
}

test("formats the current game path and observer identity", () => {
  assert.equal(formatGameContext({
    url: "https://www.chess.com/game/live/173449543784?tab=analysis#board",
    boardInstance: 2,
    observerInstance: 3,
    observerAgeMs: 18_432,
  }), [
    "Game context",
    "url: /game/live/173449543784?tab=analysis#board",
    "gameId: 173449543784",
    "boardInstance: 2",
    "observerInstance: 3",
    "observerAgeMs: 18432",
  ].join("\n"));
});

test("does not invent a game id outside a game URL", () => {
  assert.equal(formatGameContext({
    url: "https://www.chess.com/play/online",
    boardInstance: 1,
    observerInstance: 1,
    observerAgeMs: 0,
  }), [
    "Game context",
    "url: /play/online",
    "gameId: unavailable",
    "boardInstance: 1",
    "observerInstance: 1",
    "observerAgeMs: 0",
  ].join("\n"));
});

test("does not extract a game id from another origin or a prefixed route", () => {
  assert.equal(extractChessComGameId("https://example.com/game/live/123"), null);
  assert.equal(extractChessComGameId("https://www.chess.com/prefix/game/456"), null);
});

test("normalizes a non-finite observer age", () => {
  assert.equal(formatGameContext({
    url: "https://www.chess.com/game/live/123",
    boardInstance: 1,
    observerInstance: 1,
    observerAgeMs: Number.NaN,
  }), [
    "Game context",
    "url: /game/live/123",
    "gameId: 123",
    "boardInstance: 1",
    "observerInstance: 1",
    "observerAgeMs: 0",
  ].join("\n"));
});
