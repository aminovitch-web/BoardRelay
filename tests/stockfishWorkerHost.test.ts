import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("stockfish worker host instruments worker-local fetches before importing Stockfish", () => {
  const source = readFileSync("extension/firefox/stockfish-worker-host.js", "utf8");

  assert.match(source, /self\.fetch/);
  assert.match(source, /boardrelay-worker-fetch/);
  assert.match(source, /resolvedUrl/);
  assert.match(source, /fetch-success/);
  assert.match(source, /fetch-error/);
  assert.match(source, /importScripts\(stockfishJsUrl\)/);
});

test("smoke engine bootstraps the worker host with the exact encoded WASM URL", () => {
  const source = readFileSync("extension/firefox/smoke-engine.js", "utf8");

  assert.match(source, /encodeURIComponent/);
  assert.match(source, /buildWorkerBootstrapUrl/);
  assert.match(source, /`\$\{workerUrl\}#\$\{encodeURIComponent\(wasmUrl\)\}`/);
  assert.match(source, /stockfish-18-lite-single\.wasm/);
  assert.match(source, /new Worker\(workerBootstrapUrl\)/);
});
