import assert from "node:assert/strict";
import test from "node:test";

import { readClocks } from "../src/chesscom/clockReader.js";
import { SELECTORS } from "../src/chesscom/selectors.js";
import { fakeElement, fakeRoot } from "./domFakes.js";

function clock(classes: readonly string[], time: string | null): Element {
  return fakeElement({
    classes,
    query: {
      [SELECTORS.CLOCK_TIME]: time === null ? null : fakeElement({ textContent: time }),
    },
  });
}

test("reads both Online clocks and the active white color", () => {
  const black = clock(["clock-component", "clock-top", "clock-black"], "10:00");
  const white = clock(["clock-component", "clock-bottom", "clock-white", "clock-player-turn"], "09:58");
  const root = fakeRoot({
    query: { [SELECTORS.ACTIVE_CLOCK]: white },
    queryAll: { [SELECTORS.CLOCK]: [black, white] },
  });

  assert.deepEqual(readClocks(root, 123), {
    white: "09:58",
    black: "10:00",
    activeColor: "white",
    timestamp: 123,
  });
});

test("detects black to move from clock-player-turn", () => {
  const black = clock(["clock-component", "clock-black", "clock-player-turn"], "08:42");
  const root = fakeRoot({
    query: { [SELECTORS.ACTIVE_CLOCK]: black },
    queryAll: { [SELECTORS.CLOCK]: [black] },
  });

  assert.equal(readClocks(root, 1).activeColor, "black");
});

test("missing or color-ambiguous clocks stay null", () => {
  const ambiguous = clock(["clock-component", "clock-white", "clock-black", "clock-player-turn"], null);
  const root = fakeRoot({
    query: { [SELECTORS.ACTIVE_CLOCK]: ambiguous },
    queryAll: { [SELECTORS.CLOCK]: [ambiguous] },
  });

  assert.deepEqual(readClocks(root, 1), {
    white: null,
    black: null,
    activeColor: null,
    timestamp: 1,
  });
});
