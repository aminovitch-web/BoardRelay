/**
 * BoardRelay Engine Layer - ModeGuard.
 *
 * Determines whether engine analysis is permitted for a given application mode.
 * Any unrecognized / unknown mode fails CLOSED (no analysis).
 */

import { APP_MODES, type AppMode } from "./engineTypes.js";

const AUTHORIZED_MODES = new Set<AppMode>(APP_MODES);
const RECOGNIZED_MODES = new Set<AppMode>(APP_MODES);

export const BOARDRELAY_MODE_ATTRIBUTE = "data-boardrelay-mode";

export type ModeGuardResult =
  | { readonly allowed: true }
  | { readonly allowed: false; readonly reason: string };

export function checkModeGuard(mode: AppMode): ModeGuardResult {
  if (AUTHORIZED_MODES.has(mode)) {
    return { allowed: true };
  }
  return { allowed: false, reason: `unrecognized application mode: ${mode}` };
}

export function isModeAuthorized(mode: AppMode): boolean {
  return checkModeGuard(mode).allowed;
}

export function parseAppMode(value: string | null | undefined): AppMode | null {
  if (value === null || value === undefined) return null;
  const normalized = value.trim().toUpperCase();
  if (!RECOGNIZED_MODES.has(normalized as AppMode)) return null;
  return normalized as AppMode;
}

function resolveDocumentElement(root: ParentNode): Element | null {
  if ("documentElement" in root) {
    return root.documentElement as Element | null;
  }
  const nodeRoot = root as ParentNode & { ownerDocument?: Document | null };
  return nodeRoot.ownerDocument?.documentElement ?? null;
}

export function readConfiguredAppMode(root: ParentNode): AppMode {
  const documentElement = resolveDocumentElement(root);
  const raw = documentElement?.getAttribute(BOARDRELAY_MODE_ATTRIBUTE) ?? null;
  return parseAppMode(raw) ?? "HUMAN_LIVE";
}

export function writeConfiguredAppMode(
  root: ParentNode,
  requestedMode: string | null | undefined,
): AppMode | null {
  const mode = parseAppMode(requestedMode);
  if (mode === null) return null;

  const documentElement = resolveDocumentElement(root);
  if (documentElement === null) return null;

  documentElement.setAttribute(BOARDRELAY_MODE_ATTRIBUTE, mode);
  return mode;
}
