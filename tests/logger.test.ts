import assert from "node:assert/strict";
import test from "node:test";

import { createConsoleLogger } from "../src/diagnostics/logger.js";

test("prefixes every console diagnostic with a non-decreasing monotonic age", () => {
  const times = [100, 100, 125, 110, 140];
  let timeIndex = 0;
  const messages: string[] = [];
  const output = {
    debug(message: string): void { messages.push(message); },
    info(message: string): void { messages.push(message); },
    warn(message: string): void { messages.push(message); },
    error(message: string): void { messages.push(message); },
  };
  const logger = createConsoleLogger(
    () => times[timeIndex++] ?? 140,
    output,
  );

  logger.debug("Adapter started");
  logger.info("Board detected");
  logger.warn("Snapshot synchronized");
  logger.error("read failed");

  assert.deepEqual(messages, [
    "[BoardRelay +0ms] Adapter started",
    "[BoardRelay +25ms] Board detected",
    "[BoardRelay +25ms] Snapshot synchronized",
    "[BoardRelay +40ms] read failed",
  ]);
});
