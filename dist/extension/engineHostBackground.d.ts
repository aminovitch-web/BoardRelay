import { type EngineHostRuntimeApi } from "../engine/engineHostProtocol.js";
import type { EngineControllerFactory } from "../engine/engineTypes.js";
export declare function registerEngineHost(runtimeApi?: EngineHostRuntimeApi | null, controllerFactory?: EngineControllerFactory): boolean;
