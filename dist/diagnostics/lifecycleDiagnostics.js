function describeCause(cause) {
    try {
        return cause instanceof Error ? cause.message : String(cause);
    }
    catch {
        return "unprintable cause";
    }
}
export function reportError(logger, context, cause) {
    logger.error(`${context}: ${describeCause(cause)}`);
}
export const reportLifecycleError = reportError;
//# sourceMappingURL=lifecycleDiagnostics.js.map