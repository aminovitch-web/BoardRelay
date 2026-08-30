import type {
  EngineControllerPort,
  EngineLifecycleCallbacks,
  EngineStatus,
} from "./engineTypes.js";
import {
  ENGINE_HOST_PORT_NAME,
  resolveEngineHostRuntimeApi,
  type EngineHostEvent,
  type EngineHostRuntimeApi,
  type RuntimePort,
} from "./engineHostProtocol.js";

class RuntimeEngineController implements EngineControllerPort {
  private status: EngineStatus = "idle";
  private readonly callbacks: EngineLifecycleCallbacks;
  private port: RuntimePort | null;
  private readonly messageListener: (message: unknown) => void;
  private readonly disconnectListener: () => void;

  constructor(
    callbacks: EngineLifecycleCallbacks,
    runtimeApi: EngineHostRuntimeApi,
  ) {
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

  getStatus(): EngineStatus {
    return this.status;
  }

  start(): void {
    if (this.status === "disposed") return;
    this.post({ kind: "start" });
  }

  analyze(fen: string): void {
    if (this.status === "disposed") return;
    this.post({ kind: "analyze", fen });
  }

  stop(): void {
    if (this.status === "disposed") return;
    this.post({ kind: "stop" });
  }

  dispose(): void {
    if (this.status === "disposed") return;
    this.post({ kind: "dispose" });
    this.setStatus("disposed");
    this.detachPort();
  }

  private handleMessage(message: unknown): void {
    if (typeof message !== "object" || message === null) return;
    const event = message as EngineHostEvent;
    switch (event.kind) {
      case "status":
        console.debug(`[BoardRelay Engine Port] Received status status=${event.status}`);
        this.setStatus(event.status);
        return;
      case "result":
        console.debug(
          `[BoardRelay Engine Port] Received result analysisId=${event.result.analysisId} positionId=${event.result.positionId} status=${event.result.status} bestmove=${event.result.bestmove ?? "unavailable"}`,
        );
        this.callbacks.onResult(event.result);
        return;
      case "error": {
        const error = new Error(event.message);
        if (event.stack !== null) error.stack = event.stack;
        console.error(
          `[BoardRelay Engine Port] Received error status=${this.status} message=${event.message}\n${event.stack ?? "unavailable"}`,
        );
        this.setStatus("error");
        this.callbacks.onError(error);
        return;
      }
    }
  }

  private handleDisconnect(): void {
    if (this.status === "disposed") return;
    this.port = null;
    this.setStatus("error");
    const error = new Error(
      `Engine host disconnected (port=${ENGINE_HOST_PORT_NAME}, previousStatus=${this.status})`,
    );
    console.error(`[BoardRelay Engine Port] ${error.message}`);
    this.callbacks.onError(error);
  }

  private post(message: unknown): void {
    this.port?.postMessage(message);
  }

  private setStatus(status: EngineStatus): void {
    this.status = status;
    this.callbacks.onStatusChange?.(status);
  }

  private detachPort(): void {
    const port = this.port;
    if (port === null) return;
    port.onMessage.removeListener(this.messageListener);
    port.onDisconnect.removeListener(this.disconnectListener);
    this.port = null;
    port.disconnect();
  }
}

export function createRuntimeEngineController(
  callbacks: EngineLifecycleCallbacks,
  runtimeApi: EngineHostRuntimeApi | null = resolveEngineHostRuntimeApi(),
): EngineControllerPort {
  if (runtimeApi === null) {
    throw new Error("Extension runtime API is unavailable");
  }
  return new RuntimeEngineController(callbacks, runtimeApi);
}
