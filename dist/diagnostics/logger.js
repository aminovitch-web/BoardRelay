import { monotonicNow } from "./monotonicTime.js";
export function createConsoleLogger(now = monotonicNow, output = console) {
    const startedAtMs = now();
    let lastElapsedMs = 0;
    const format = (message) => {
        const measured = Math.round(now() - startedAtMs);
        if (Number.isFinite(measured)) {
            lastElapsedMs = Math.max(lastElapsedMs, measured, 0);
        }
        return `[BoardRelay +${lastElapsedMs}ms] ${message}`;
    };
    return {
        debug(message) { output.debug(format(message)); },
        info(message) { output.info(format(message)); },
        warn(message) { output.warn(format(message)); },
        error(message) { output.error(format(message)); },
    };
}
export const consoleLogger = createConsoleLogger();
//# sourceMappingURL=logger.js.map