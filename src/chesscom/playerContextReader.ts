import type { Color } from "../game/types.js";
import { readClockColor } from "./clockReader.js";
import { CLASS_NAMES, SELECTORS } from "./selectors.js";

export type PlayerPosition = "top" | "bottom";

export type AuthenticatedIdentityUnavailableReason =
  | "authenticated-member-link-not-found"
  | "authenticated-member-link-invalid"
  | "authenticated-member-links-conflict";

export type AuthenticatedIdentity =
  | {
      readonly kind: "available";
      readonly username: string;
      readonly source: "sidebar-member-link";
    }
  | {
      readonly kind: "unavailable";
      readonly reason: AuthenticatedIdentityUnavailableReason;
    };

export type PlayerContextUnavailableReason =
  | AuthenticatedIdentityUnavailableReason
  | "authenticated-player-not-found"
  | "authenticated-player-ambiguous";

export interface PlayerIdentity {
  readonly username: string | null;
  readonly position: PlayerPosition | null;
  readonly color: Color | null;
  readonly rating: number | null;
}

export type PlayerContextMismatch =
  | {
      readonly kind: "ambiguous-clock-color";
      readonly position: PlayerPosition;
    }
  | {
      readonly kind: "positional-clock-conflict";
      readonly position: PlayerPosition;
      readonly colors: readonly Color[];
    }
  | {
      readonly kind: "position-color-conflict";
      readonly position: "both";
      readonly topColor: Color;
      readonly bottomColor: Color;
    };

export interface PlayerContext {
  readonly authenticated: AuthenticatedIdentity;
  readonly local: PlayerIdentity;
  readonly opponent: PlayerIdentity;
  readonly unavailableReason: PlayerContextUnavailableReason | null;
  readonly mismatches: readonly PlayerContextMismatch[];
  readonly timestamp: number;
}

interface PlayerSlot {
  readonly username: string | null;
  readonly position: PlayerPosition;
  readonly color: Color | null;
  readonly rating: number | null;
}

interface ParsedMemberIdentity {
  readonly username: string;
  readonly normalizedUsername: string;
}

const MEMBER_PATH = /^\/member\/([^/]+)\/?$/i;
const CHESS_COM_HOSTS = new Set(["chess.com", "www.chess.com"]);

function displayText(value: string | null | undefined): string | null {
  const trimmed = value?.trim() ?? "";
  return trimmed.length === 0 ? null : trimmed;
}

function normalizeUsername(username: string): string {
  return username.trim().toLowerCase();
}

function parseMemberIdentity(link: Element): ParsedMemberIdentity | null {
  const href = displayText(link.getAttribute("href"));
  if (href === null) return null;

  let url: URL;
  try {
    url = new URL(href, "https://www.chess.com");
  } catch {
    return null;
  }
  if (
    (url.protocol !== "https:" && url.protocol !== "http:")
    || !CHESS_COM_HOSTS.has(url.hostname.toLowerCase())
  ) return null;

  const encodedSegment = MEMBER_PATH.exec(url.pathname)?.[1];
  if (encodedSegment === undefined) return null;

  let pathUsername: string;
  try {
    pathUsername = decodeURIComponent(encodedSegment);
  } catch {
    return null;
  }
  if (
    pathUsername.length === 0
    || pathUsername !== pathUsername.trim()
    || /[\/\\\u0000-\u001f\u007f]/.test(pathUsername)
  ) return null;

  const normalizedUsername = normalizeUsername(pathUsername);
  const linkText = displayText(link.textContent);
  const username = linkText !== null && normalizeUsername(linkText) === normalizedUsername
    ? linkText
    : pathUsername;
  return { username, normalizedUsername };
}

export function readAuthenticatedIdentity(root: ParentNode): AuthenticatedIdentity {
  const links = [...root.querySelectorAll(SELECTORS.AUTHENTICATED_MEMBER_LINK)];
  if (links.length === 0) {
    return {
      kind: "unavailable",
      reason: "authenticated-member-link-not-found",
    };
  }

  const candidates = links.map(parseMemberIdentity);
  if (candidates.some((candidate) => candidate === null)) {
    return {
      kind: "unavailable",
      reason: "authenticated-member-link-invalid",
    };
  }

  const parsed = candidates as ParsedMemberIdentity[];
  const first = parsed[0];
  if (first === undefined) {
    return {
      kind: "unavailable",
      reason: "authenticated-member-link-not-found",
    };
  }
  if (parsed.some((candidate) => candidate.normalizedUsername !== first.normalizedUsername)) {
    return {
      kind: "unavailable",
      reason: "authenticated-member-links-conflict",
    };
  }
  return {
    kind: "available",
    username: first.username,
    source: "sidebar-member-link",
  };
}

function hasBothColorClasses(
  element: Element,
  whiteClass: string,
  blackClass: string,
): boolean {
  return element.classList.contains(whiteClass)
    && element.classList.contains(blackClass);
}

function readPositionalClockColor(
  root: ParentNode,
  position: PlayerPosition,
  mismatches: PlayerContextMismatch[],
): Color | null {
  const positionClass = position === "top"
    ? CLASS_NAMES.CLOCK_TOP
    : CLASS_NAMES.CLOCK_BOTTOM;
  const colors = new Set<Color>();
  let ambiguous = false;

  for (const clock of root.querySelectorAll(SELECTORS.CLOCK)) {
    if (!clock.classList.contains(positionClass)) continue;
    if (hasBothColorClasses(clock, CLASS_NAMES.CLOCK_WHITE, CLASS_NAMES.CLOCK_BLACK)) {
      ambiguous = true;
      continue;
    }
    const color = readClockColor(clock);
    if (color !== null) colors.add(color);
  }

  if (ambiguous) {
    mismatches.push({ kind: "ambiguous-clock-color", position });
    return null;
  }
  if (colors.size > 1) {
    mismatches.push({
      kind: "positional-clock-conflict",
      position,
      colors: [...colors].sort(),
    });
    return null;
  }
  return colors.values().next().value ?? null;
}

function parseRating(element: Element | null): number | null {
  const text = displayText(element?.textContent);
  const digits = text === null ? undefined : /^\((\d+)\)$/.exec(text)?.[1];
  if (digits === undefined) return null;
  const rating = Number(digits);
  return Number.isSafeInteger(rating) ? rating : null;
}

function readPlayerSlot(
  root: ParentNode,
  position: PlayerPosition,
  mismatches: PlayerContextMismatch[],
): PlayerSlot {
  const containerSelector = position === "top"
    ? SELECTORS.PLAYER_TOP
    : SELECTORS.PLAYER_BOTTOM;
  const container = root.querySelector(containerSelector);
  const usernameElement = container?.querySelector(SELECTORS.PLAYER_USERNAME) ?? null;
  const username = displayText(usernameElement?.textContent);

  return {
    username,
    position,
    color: readPositionalClockColor(root, position, mismatches),
    rating: parseRating(container?.querySelector(SELECTORS.PLAYER_RATING) ?? null),
  };
}

function asIdentity(slot: PlayerSlot): PlayerIdentity {
  return { ...slot };
}

function unavailableIdentity(): PlayerIdentity {
  return {
    username: null,
    position: null,
    color: null,
    rating: null,
  };
}

export function readPlayerContext(
  root: ParentNode,
  timestamp = Date.now(),
): PlayerContext {
  const authenticated = readAuthenticatedIdentity(root);
  const mismatches: PlayerContextMismatch[] = [];
  let top = readPlayerSlot(root, "top", mismatches);
  let bottom = readPlayerSlot(root, "bottom", mismatches);

  if (top.color !== null && top.color === bottom.color) {
    mismatches.push({
      kind: "position-color-conflict",
      position: "both",
      topColor: top.color,
      bottomColor: bottom.color,
    });
    top = { ...top, color: null };
    bottom = { ...bottom, color: null };
  }

  if (authenticated.kind === "unavailable") {
    return {
      authenticated,
      local: unavailableIdentity(),
      opponent: unavailableIdentity(),
      unavailableReason: authenticated.reason,
      mismatches,
      timestamp,
    };
  }

  const normalizedAuthenticated = normalizeUsername(authenticated.username);
  const topMatches = top.username !== null
    && normalizeUsername(top.username) === normalizedAuthenticated;
  const bottomMatches = bottom.username !== null
    && normalizeUsername(bottom.username) === normalizedAuthenticated;

  if (topMatches === bottomMatches) {
    return {
      authenticated,
      local: unavailableIdentity(),
      opponent: unavailableIdentity(),
      unavailableReason: topMatches
        ? "authenticated-player-ambiguous"
        : "authenticated-player-not-found",
      mismatches,
      timestamp,
    };
  }

  const local = topMatches ? top : bottom;
  let opponent = topMatches ? bottom : top;
  const opponentHasColorMismatch = mismatches.some((mismatch) => (
    mismatch.position === "both" || mismatch.position === opponent.position
  ));
  if (
    local.color !== null
    && opponent.color === null
    && !opponentHasColorMismatch
  ) {
    opponent = {
      ...opponent,
      color: local.color === "white" ? "black" : "white",
    };
  }
  return {
    authenticated,
    local: asIdentity(local),
    opponent: asIdentity(opponent),
    unavailableReason: null,
    mismatches,
    timestamp,
  };
}
