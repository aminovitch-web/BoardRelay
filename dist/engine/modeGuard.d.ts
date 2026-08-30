/**
 * BoardRelay Engine Layer - ModeGuard.
 *
 * Determines whether engine analysis is permitted for a given application mode.
 * Any unrecognized / unknown mode fails CLOSED (no analysis).
 */
import { type AppMode } from "./engineTypes.js";
export declare const BOARDRELAY_MODE_ATTRIBUTE = "data-boardrelay-mode";
export type ModeGuardResult = {
    readonly allowed: true;
} | {
    readonly allowed: false;
    readonly reason: string;
};
export declare function checkModeGuard(mode: AppMode): ModeGuardResult;
export declare function isModeAuthorized(mode: AppMode): boolean;
export declare function parseAppMode(value: string | null | undefined): AppMode | null;
export declare function readConfiguredAppMode(root: ParentNode): AppMode;
export declare function writeConfiguredAppMode(root: ParentNode, requestedMode: string | null | undefined): AppMode | null;
