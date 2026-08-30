import type { EngineControllerPort, EngineLifecycleCallbacks } from "./engineTypes.js";
import { type EngineHostRuntimeApi } from "./engineHostProtocol.js";
export declare function createRuntimeEngineController(callbacks: EngineLifecycleCallbacks, runtimeApi?: EngineHostRuntimeApi | null): EngineControllerPort;
