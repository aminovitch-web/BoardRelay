/**
 * BoardRelay Engine Layer - ModeGuard.
 *
 * Determines whether engine analysis is permitted for a given application mode.
 * Any unrecognized / unknown mode fails CLOSED (no analysis).
 */
import { APP_MODES } from "./engineTypes.js";
const AUTHORIZED_MODES = new Set(APP_MODES);
const RECOGNIZED_MODES = new Set(APP_MODES);
export const BOARDRELAY_MODE_ATTRIBUTE = "data-boardrelay-mode";
export function checkModeGuard(mode) {
    if (AUTHORIZED_MODES.has(mode)) {
        return { allowed: true };
    }
    return { allowed: false, reason: `unrecognized application mode: ${mode}` };
}
export function isModeAuthorized(mode) {
    return checkModeGuard(mode).allowed;
}
export function parseAppMode(value) {
    if (value === null || value === undefined)
        return null;
    const normalized = value.trim().toUpperCase();
    if (!RECOGNIZED_MODES.has(normalized))
        return null;
    return normalized;
}
function resolveDocumentElement(root) {
    if ("documentElement" in root) {
        return root.documentElement;
    }
    const nodeRoot = root;
    return nodeRoot.ownerDocument?.documentElement ?? null;
}
export function readConfiguredAppMode(root) {
    const documentElement = resolveDocumentElement(root);
    const raw = documentElement?.getAttribute(BOARDRELAY_MODE_ATTRIBUTE) ?? null;
    return parseAppMode(raw) ?? "HUMAN_LIVE";
}
export function writeConfiguredAppMode(root, requestedMode) {
    const mode = parseAppMode(requestedMode);
    if (mode === null)
        return null;
    const documentElement = resolveDocumentElement(root);
    if (documentElement === null)
        return null;
    documentElement.setAttribute(BOARDRELAY_MODE_ATTRIBUTE, mode);
    return mode;
}
//# sourceMappingURL=modeGuard.js.map