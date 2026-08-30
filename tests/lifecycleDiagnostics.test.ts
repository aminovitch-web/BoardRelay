import assert from "node:assert/strict";
import test from "node:test";

import { reportLifecycleError } from "../src/diagnostics/lifecycleDiagnostics.js";
import type { Logger } from "../src/diagnostics/logger.js";

class ErrorCapturingLogger implements Logger {
  readonly errors: string[] = [];

  debug(_message: string): void {}
  info(_message: string): void {}
  warn(_message: string): void {}
  error(message: string): void { this.errors.push(message); }
}

test("centralizes lifecycle Error diagnostics", () => {
  const logger = new ErrorCapturingLogger();

  reportLifecycleError(logger, "Lifecycle reconcile failed", new Error("boom"));

  assert.deepEqual(logger.errors, ["Lifecycle reconcile failed: boom"]);
});

test("centralizes non-Error lifecycle diagnostics without throwing", () => {
  const logger = new ErrorCapturingLogger();

  reportLifecycleError(logger, "Adapter disconnect failed", "closed unexpectedly");
  reportLifecycleError(logger, "Snapshot diagnostics failed", null);

  assert.deepEqual(logger.errors, [
    "Adapter disconnect failed: closed unexpectedly",
    "Snapshot diagnostics failed: null",
  ]);
});

test("falls back safely when an unknown cause cannot be converted to text", () => {
  const logger = new ErrorCapturingLogger();
  const hostileCause = {
    [Symbol.toPrimitive](): never { throw new Error("conversion boom"); },
  };

  assert.doesNotThrow(() => {
    reportLifecycleError(logger, "Lifecycle failed", hostileCause);
  });
  assert.deepEqual(logger.errors, ["Lifecycle failed: unprintable cause"]);
});
