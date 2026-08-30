import assert from "node:assert/strict";
import test from "node:test";

import { createMonotonicClock } from "../src/diagnostics/monotonicTime.js";

test("clamps a fallback clock that moves backward or becomes non-finite", () => {
  const samples = [1_000, 900, Number.NaN, Number.POSITIVE_INFINITY, 1_100];
  let index = 0;
  const now = createMonotonicClock(() => samples[index++] ?? 1_100);

  assert.deepEqual([now(), now(), now(), now(), now()], [
    1_000,
    1_000,
    1_000,
    1_000,
    1_100,
  ]);
});
