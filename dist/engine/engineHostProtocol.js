export const ENGINE_HOST_PORT_NAME = "boardrelay-engine";
export function resolveEngineHostRuntimeApi() {
    const runtimeGlobal = globalThis;
    if (runtimeGlobal.browser !== undefined)
        return runtimeGlobal.browser;
    if (runtimeGlobal.chrome !== undefined)
        return runtimeGlobal.chrome;
    return null;
}
export function isEngineHostCommand(message) {
    if (typeof message !== "object" || message === null)
        return false;
    const kind = message.kind;
    if (kind === "start" || kind === "stop" || kind === "dispose")
        return true;
    return kind === "analyze" && typeof message.fen === "string";
}
export function asEngineHostErrorEvent(error) {
    if (error instanceof Error) {
        return {
            kind: "error",
            message: error.message,
            stack: error.stack ?? null,
        };
    }
    return {
        kind: "error",
        message: String(error),
        stack: null,
    };
}
//# sourceMappingURL=engineHostProtocol.js.map