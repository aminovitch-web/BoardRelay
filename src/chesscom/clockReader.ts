import type { Color } from "../game/types.js";
import { CLASS_NAMES, SELECTORS } from "./selectors.js";

export interface ClockSnapshot {
  readonly white: string | null;
  readonly black: string | null;
  readonly activeColor: Color | null;
  readonly timestamp: number;
}

export function readClockColor(element: Element | null): Color | null {
  if (element === null) return null;
  const isWhite = element.classList.contains(CLASS_NAMES.CLOCK_WHITE);
  const isBlack = element.classList.contains(CLASS_NAMES.CLOCK_BLACK);
  if (isWhite === isBlack) return null;
  return isWhite ? "white" : "black";
}

function clockTime(element: Element): string | null {
  const node = element.querySelector(SELECTORS.CLOCK_TIME)
    ?? element.querySelector(".clock-time-monospace")
    ?? element.querySelector('[role="timer"]')
    ?? element.querySelector(".clock-time");
  const value = (node ?? element).textContent?.trim();
  return value === undefined || value.length === 0 ? null : value;
}

export function readClocks(root: ParentNode, timestamp = Date.now()): ClockSnapshot {
  let white: string | null = null;
  let black: string | null = null;

  for (const clock of root.querySelectorAll(SELECTORS.CLOCK)) {
    const color = readClockColor(clock);
    if (color === "white") white = clockTime(clock);
    if (color === "black") black = clockTime(clock);
  }

  return {
    white,
    black,
    activeColor: readClockColor(root.querySelector(SELECTORS.ACTIVE_CLOCK)),
    timestamp,
  };
}
