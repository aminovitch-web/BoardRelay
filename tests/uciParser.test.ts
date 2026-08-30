import assert from "node:assert/strict";
import test from "node:test";

import { parseUciLine } from "../src/engine/uciParser.js";

// ---------------------------------------------------------------------------
// Parsing: uciok / readyok
// ---------------------------------------------------------------------------

test("parses 'uciok'", () => {
  const result = parseUciLine("uciok");
  assert.equal(result.kind, "uciok");
});

test("parses 'readyok'", () => {
  const result = parseUciLine("readyok");
  assert.equal(result.kind, "readyok");
});

test("handles leading/trailing whitespace on uciok", () => {
  const result = parseUciLine("  uciok  ");
  assert.equal(result.kind, "uciok");
});

// ---------------------------------------------------------------------------
// Parsing: bestmove
// ---------------------------------------------------------------------------

test("parses bestmove without ponder", () => {
  const result = parseUciLine("bestmove e2e4");
  assert.equal(result.kind, "bestmove");
  if (result.kind === "bestmove") {
    assert.equal(result.bestmove, "e2e4");
    assert.equal(result.ponder, null);
  }
});

test("parses bestmove with ponder", () => {
  const result = parseUciLine("bestmove e2e4 ponder e7e5");
  assert.equal(result.kind, "bestmove");
  if (result.kind === "bestmove") {
    assert.equal(result.bestmove, "e2e4");
    assert.equal(result.ponder, "e7e5");
  }
});

test("parses bestmove (none) as unknown", () => {
  const result = parseUciLine("bestmove (none)");
  assert.equal(result.kind, "unknown");
});

test("parses ponder (none) as no ponder", () => {
  const result = parseUciLine("bestmove e2e4 ponder (none)");
  assert.equal(result.kind, "bestmove");
  if (result.kind === "bestmove") {
    assert.equal(result.bestmove, "e2e4");
    assert.equal(result.ponder, null);
  }
});

// ---------------------------------------------------------------------------
// Parsing: info depth
// ---------------------------------------------------------------------------

test("parses info depth", () => {
  const result = parseUciLine("info depth 12");
  assert.equal(result.kind, "info");
  if (result.kind === "info") {
    assert.equal(result.info.depth, 12);
  }
});

// ---------------------------------------------------------------------------
// Parsing: info score cp
// ---------------------------------------------------------------------------

test("parses positive score cp", () => {
  const result = parseUciLine("info depth 5 score cp 42");
  assert.equal(result.kind, "info");
  if (result.kind === "info") {
    assert.equal(result.info.score?.type, "cp");
    assert.equal(result.info.score?.cp, 42);
  }
});

test("parses negative score cp", () => {
  const result = parseUciLine("info depth 5 score cp -200");
  assert.equal(result.kind, "info");
  if (result.kind === "info") {
    assert.equal(result.info.score?.type, "cp");
    assert.equal(result.info.score?.cp, -200);
  }
});

// ---------------------------------------------------------------------------
// Parsing: info score mate
// ---------------------------------------------------------------------------

test("parses positive mate score", () => {
  const result = parseUciLine("info depth 3 score mate 5");
  assert.equal(result.kind, "info");
  if (result.kind === "info") {
    assert.equal(result.info.score?.type, "mate");
    assert.equal(result.info.score?.mate, 5);
  }
});

test("parses negative mate score (being mated)", () => {
  const result = parseUciLine("info depth 3 score mate -3");
  assert.equal(result.kind, "info");
  if (result.kind === "info") {
    assert.equal(result.info.score?.type, "mate");
    assert.equal(result.info.score?.mate, -3);
  }
});

// ---------------------------------------------------------------------------
// Parsing: info pv
// ---------------------------------------------------------------------------

test("parses principal variation", () => {
  const result = parseUciLine("info depth 10 score cp 30 pv e2e4 e7e5 g1f3");
  assert.equal(result.kind, "info");
  if (result.kind === "info") {
    assert.deepEqual(result.info.pv, ["e2e4", "e7e5", "g1f3"]);
  }
});

test("parses info with depth, score, and pv together", () => {
  const result = parseUciLine(
    "info depth 15 seldepth 20 multipv 1 score cp 55 nodes 100000 nps 500000 time 200 pv d2d4 d7d5 c2c4",
  );
  assert.equal(result.kind, "info");
  if (result.kind === "info") {
    assert.equal(result.info.depth, 15);
    assert.equal(result.info.score?.type, "cp");
    assert.equal(result.info.score?.cp, 55);
    assert.deepEqual(result.info.pv, ["d2d4", "d7d5", "c2c4"]);
  }
});

// ---------------------------------------------------------------------------
// Parsing: robustness
// ---------------------------------------------------------------------------

test("returns unknown for unrecognized lines", () => {
  const result = parseUciLine("Stockfish 18 by T. Romstad et al.");
  assert.equal(result.kind, "unknown");
  if (result.kind === "unknown") {
    assert.equal(result.raw, "Stockfish 18 by T. Romstad et al.");
  }
});

test("returns unknown for empty line", () => {
  const result = parseUciLine("");
  assert.equal(result.kind, "unknown");
});

test("does not crash on malformed info line", () => {
  const result = parseUciLine("info score cp");
  assert.equal(result.kind, "info");
  // score cp without value → score is absent
  if (result.kind === "info") {
    assert.equal(result.info.score, undefined);
  }
});

test("does not crash on info with only spaces", () => {
  const result = parseUciLine("info   ");
  assert.equal(result.kind, "info");
});

test("ignores unknown tokens inside info lines gracefully", () => {
  const result = parseUciLine("info depth 8 someunknowntoken 99 score cp 10");
  assert.equal(result.kind, "info");
  if (result.kind === "info") {
    assert.equal(result.info.depth, 8);
    assert.equal(result.info.score?.cp, 10);
  }
});

test("parses score with upperbound modifier", () => {
  const result = parseUciLine("info depth 5 score cp 100 upperbound pv e2e4");
  assert.equal(result.kind, "info");
  if (result.kind === "info") {
    assert.equal(result.info.score?.cp, 100);
    // pv after upperbound modifier should still be parsed
    assert.deepEqual(result.info.pv, ["e2e4"]);
  }
});

test("handles multiple consecutive info lines correctly", () => {
  const lines = [
    "info depth 1 score cp 10 pv e2e4",
    "info depth 2 score cp 20 pv e2e4 e7e5",
    "info depth 3 score cp 30 pv e2e4 e7e5 g1f3",
  ];
  let lastDepth = 0;
  for (const line of lines) {
    const result = parseUciLine(line);
    assert.equal(result.kind, "info");
    if (result.kind === "info" && result.info.depth !== undefined) {
      assert.ok(result.info.depth > lastDepth);
      lastDepth = result.info.depth;
    }
  }
  assert.equal(lastDepth, 3);
});

test("never throws on arbitrary malformed input", () => {
  const malformedInputs = [
    "!!!",
    "info score mate abc",
    "bestmove",
    "bestmove   ponder",
    "info depth xyz",
    "score cp 50",
    "wdl 500 300 200",
  ];
  for (const input of malformedInputs) {
    assert.doesNotThrow(() => parseUciLine(input), `Should not throw on: ${input}`);
  }
});
