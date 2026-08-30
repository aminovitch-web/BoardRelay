import { ENGINE_HOST_PORT_NAME, resolveEngineHostRuntimeApi, } from "./engineHostProtocol.js";
class RuntimeEngineController {
    status = "idle";
    callbacks;
    port;
    messageListener;
    disconnectListener;
    constructor(callbacks, runtimeApi) {
        this.callbacks = callbacks;
        const connect = runtimeApi.runtime?.connect;
        if (typeof connect !== "function") {
            throw new Error("Extension runtime connect() is unavailable");
        }
        this.port = connect({ name: ENGINE_HOST_PORT_NAME });
        this.messageListener = (message) => this.handleMessage(message);
        this.disconnectListener = () => this.handleDisconnect();
        this.port.onMessage.addListener(this.messageListener);
        this.port.onDisconnect.addListener(this.disconnectListener);
    }
    getStatus() {
        return this.status;
    }
    start() {
        if (this.status === "disposed")
            return;
        this.post({ kind: "start" });
    }
    analyze(fen) {
        if (this.status === "disposed")
            return;
        this.post({ kind: "analyze", fen });
    }
    stop() {
        if (this.status === "disposed")
            return;
        this.post({ kind: "stop" });
    }
    dispose() {
        if (this.status === "disposed")
            return;
        this.post({ kind: "dispose" });
        this.setStatus("disposed");
        this.detachPort();
    }
    handleMessage(message) {
        if (typeof message !== "object" || message === null)
            return;
        const event = message;
        switch (event.kind) {
            case "status":
                console.debug(`[BoardRelay Engine Port] Received status status=${event.status}`);
                this.setStatus(event.status);
                return;
            case "result":
                console.debug(`[BoardRelay Engine Port] Received result analysisId=${event.result.analysisId} positionId=${event.result.positionId} status=${event.result.status} bestmove=${event.result.bestmove ?? "unavailable"}`);
                this.callbacks.onResult(event.result);
                return;
            case "error": {
                const error = new Error(event.message);
                if (event.stack !== null)
                    error.stack = event.stack;
                console.error(`[BoardRelay Engine Port] Received error status=${this.status} message=${event.message}\n${event.stack ?? "unavailable"}`);
                this.setStatus("error");
                this.callbacks.onError(error);
                return;
            }
        }
    }
    handleDisconnect() {
        if (this.status === "disposed")
            return;
        this.port = null;
        this.setStatus("error");
        const error = new Error(`Engine host disconnected (port=${ENGINE_HOST_PORT_NAME}, previousStatus=${this.status})`);
        console.error(`[BoardRelay Engine Port] ${error.message}`);
        this.callbacks.onError(error);
    }
    post(message) {
        this.port?.postMessage(message);
    }
    setStatus(status) {
        this.status = status;
        this.callbacks.onStatusChange?.(status);
    }
    detachPort() {
        const port = this.port;
        if (port === null)
            return;
        port.onMessage.removeListener(this.messageListener);
        port.onDisconnect.removeListener(this.disconnectListener);
        this.port = null;
        port.disconnect();
    }
}
export function createRuntimeEngineController(callbacks, runtimeApi = resolveEngineHostRuntimeApi()) {
    if (runtimeApi === null) {
        throw new Error("Extension runtime API is unavailable");
    }
    return new RuntimeEngineController(callbacks, runtimeApi);
}
//# sourceMappingURL=runtimeEngineController.js.map