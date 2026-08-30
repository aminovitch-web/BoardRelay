import { readClockColor } from "./clockReader.js";
import { CLASS_NAMES, SELECTORS } from "./selectors.js";
const MEMBER_PATH = /^\/member\/([^/]+)\/?$/i;
const CHESS_COM_HOSTS = new Set(["chess.com", "www.chess.com"]);
function displayText(value) {
    const trimmed = value?.trim() ?? "";
    return trimmed.length === 0 ? null : trimmed;
}
function normalizeUsername(username) {
    return username.trim().toLowerCase();
}
function parseMemberIdentity(link) {
    const href = displayText(link.getAttribute("href"));
    if (href === null)
        return null;
    let url;
    try {
        url = new URL(href, "https://www.chess.com");
    }
    catch {
        return null;
    }
    if ((url.protocol !== "https:" && url.protocol !== "http:")
        || !CHESS_COM_HOSTS.has(url.hostname.toLowerCase()))
        return null;
    const encodedSegment = MEMBER_PATH.exec(url.pathname)?.[1];
    if (encodedSegment === undefined)
        return null;
    let pathUsername;
    try {
        pathUsername = decodeURIComponent(encodedSegment);
    }
    catch {
        return null;
    }
    if (pathUsername.length === 0
        || pathUsername !== pathUsername.trim()
        || /[\/\\\u0000-\u001f\u007f]/.test(pathUsername))
        return null;
    const normalizedUsername = normalizeUsername(pathUsername);
    const linkText = displayText(link.textContent);
    const username = linkText !== null && normalizeUsername(linkText) === normalizedUsername
        ? linkText
        : pathUsername;
    return { username, normalizedUsername };
}
export function readAuthenticatedIdentity(root) {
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
    const parsed = candidates;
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
function hasBothColorClasses(element, whiteClass, blackClass) {
    return element.classList.contains(whiteClass)
        && element.classList.contains(blackClass);
}
function readPositionalClockColor(root, position, mismatches) {
    const positionClass = position === "top"
        ? CLASS_NAMES.CLOCK_TOP
        : CLASS_NAMES.CLOCK_BOTTOM;
    const colors = new Set();
    let ambiguous = false;
    for (const clock of root.querySelectorAll(SELECTORS.CLOCK)) {
        if (!clock.classList.contains(positionClass))
            continue;
        if (hasBothColorClasses(clock, CLASS_NAMES.CLOCK_WHITE, CLASS_NAMES.CLOCK_BLACK)) {
            ambiguous = true;
            continue;
        }
        const color = readClockColor(clock);
        if (color !== null)
            colors.add(color);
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
function parseRating(element) {
    const text = displayText(element?.textContent);
    const digits = text === null ? undefined : /^\((\d+)\)$/.exec(text)?.[1];
    if (digits === undefined)
        return null;
    const rating = Number(digits);
    return Number.isSafeInteger(rating) ? rating : null;
}
function readPlayerSlot(root, position, mismatches) {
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
function asIdentity(slot) {
    return { ...slot };
}
function unavailableIdentity() {
    return {
        username: null,
        position: null,
        color: null,
        rating: null,
    };
}
export function readPlayerContext(root, timestamp = Date.now()) {
    const authenticated = readAuthenticatedIdentity(root);
    const mismatches = [];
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
    const opponentHasColorMismatch = mismatches.some((mismatch) => (mismatch.position === "both" || mismatch.position === opponent.position));
    if (local.color !== null
        && opponent.color === null
        && !opponentHasColorMismatch) {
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
//# sourceMappingURL=playerContextReader.js.map