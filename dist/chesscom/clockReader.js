import { CLASS_NAMES, SELECTORS } from "./selectors.js";
export function readClockColor(element) {
    if (element === null)
        return null;
    const isWhite = element.classList.contains(CLASS_NAMES.CLOCK_WHITE);
    const isBlack = element.classList.contains(CLASS_NAMES.CLOCK_BLACK);
    if (isWhite === isBlack)
        return null;
    return isWhite ? "white" : "black";
}
function clockTime(element) {
    const node = element.querySelector(SELECTORS.CLOCK_TIME)
        ?? element.querySelector(".clock-time-monospace")
        ?? element.querySelector('[role="timer"]')
        ?? element.querySelector(".clock-time");
    const value = (node ?? element).textContent?.trim();
    return value === undefined || value.length === 0 ? null : value;
}
export function readClocks(root, timestamp = Date.now()) {
    let white = null;
    let black = null;
    for (const clock of root.querySelectorAll(SELECTORS.CLOCK)) {
        const color = readClockColor(clock);
        if (color === "white")
            white = clockTime(clock);
        if (color === "black")
            black = clockTime(clock);
    }
    return {
        white,
        black,
        activeColor: readClockColor(root.querySelector(SELECTORS.ACTIVE_CLOCK)),
        timestamp,
    };
}
//# sourceMappingURL=clockReader.js.map