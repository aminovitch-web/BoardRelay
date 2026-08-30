import { StockfishController } from "../engine/stockfishController.js";
import { createStockfishWorkerTransport } from "../engine/stockfishWorkerTransport.js";
import { ENGINE_HOST_PORT_NAME, asEngineHostErrorEvent, isEngineHostCommand, resolveEngineHostRuntimeApi, } from "../engine/engineHostProtocol.js";
function defaultEngineControllerFactory() {
    return (callbacks) => new StockfishController({
        workerFactory: createStockfishWorkerTransport,
        onResult: callbacks.onResult,
        onError: callbacks.onError,
        ...(callbacks.onStatusChange === undefined
            ? {}
            : { onStatusChange: callbacks.onStatusChange }),
    });
}
function attachEngineSession(port, controllerFactory) {
    const controller = controllerFactory({
        onResult: (result) => {
            console.debug(`[BoardRelay Engine Host] Posting result analysisId=${result.analysisId} positionId=${result.positionId} status=${result.status} bestmove=${result.bestmove ?? "unavailable"}`);
            port.postMessage({ kind: "result", result });
        },
        onError: (error) => {
            const message = error instanceof Error ? error.message : String(error);
            console.error(`[BoardRelay Engine Host] Posting error status=${controller.getStatus()} message=${message}`);
            port.postMessage(asEngineHostErrorEvent(error));
        },
        onStatusChange: (status) => {
            console.debug(`[BoardRelay Engine Host] Posting status status=${status}`);
            port.postMessage({ kind: "status", status });
        },
    });
    const onMessage = (message) => {
        if (!isEngineHostCommand(message))
            return;
        console.debug(`[BoardRelay Engine Host] Received command kind=${message.kind}${message.kind === "analyze" ? ` fen=${message.fen}` : ""}`);
        switch (message.kind) {
            case "start":
                controller.start();
                return;
            case "analyze":
                controller.analyze(message.fen);
                return;
            case "stop":
                controller.stop();
                return;
            case "dispose":
                controller.dispose();
                return;
        }
    };
    const onDisconnect = () => {
        port.onMessage.removeListener(onMessage);
        port.onDisconnect.removeListener(onDisconnect);
        controller.dispose();
    };
    port.onMessage.addListener(onMessage);
    port.onDisconnect.addListener(onDisconnect);
}
export function registerEngineHost(runtimeApi = resolveEngineHostRuntimeApi(), controllerFactory = defaultEngineControllerFactory()) {
    const onConnect = runtimeApi?.runtime?.onConnect;
    if (onConnect === undefined)
        return false;
    onConnect.addListener((port) => {
        if (port.name !== ENGINE_HOST_PORT_NAME)
            return;
        attachEngineSession(port, controllerFactory);
    });
    return true;
}
registerEngineHost();
//# sourceMappingURL=engineHostBackground.js.map