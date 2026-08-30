import type { Logger } from "./logger.js";

function describeCause(cause: unknown): string {
  try {
    return cause instanceof Error ? cause.message : String(cause);
  } catch {
    return "unprintable cause";
  }
}

export function reportError(
  logger: Logger,
  context: string,
  cause: unknown,
): void {
  logger.error(`${context}: ${describeCause(cause)}`);
}

export const reportLifecycleError = reportError;
