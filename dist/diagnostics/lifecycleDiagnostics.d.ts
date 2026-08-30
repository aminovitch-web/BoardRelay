import type { Logger } from "./logger.js";
export declare function reportError(logger: Logger, context: string, cause: unknown): void;
export declare const reportLifecycleError: typeof reportError;
