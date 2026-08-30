import { monotonicNow } from "./monotonicTime.js";

export interface Logger {
  debug(message: string): void;
  info(message: string): void;
  warn(message: string): void;
  error(message: string): void;
}

export interface DiagnosticConsole {
  debug(message: string): void;
  info(message: string): void;
  warn(message: string): void;
  error(message: string): void;
}

export function createConsoleLogger(
  now: () => number = monotonicNow,
  output: DiagnosticConsole = console,
): Logger {
  const startedAtMs = now();
  let lastElapsedMs = 0;
  const format = (message: string): string => {
    const measured = Math.round(now() - startedAtMs);
    if (Number.isFinite(measured)) {
      lastElapsedMs = Math.max(lastElapsedMs, measured, 0);
    }
    return `[BoardRelay +${lastElapsedMs}ms] ${message}`;
  };

  return {
    debug(message): void { output.debug(format(message)); },
    info(message): void { output.info(format(message)); },
    warn(message): void { output.warn(format(message)); },
    error(message): void { output.error(format(message)); },
  };
}

export const consoleLogger: Logger = createConsoleLogger();
